/**
 * The DSH compatibility contract: which upstream releases this plugin is
 * actually verified against, and how an installation is judged against that
 * list.
 *
 * This module is the ONE place the support matrix is spelled out. It is
 * deliberately pure — no cordis, no logging, no process exit — so that the
 * runtime gate (`src/compat.ts`), the static gate (`scripts/check-dsh-compat.mjs`)
 * and the tests all judge an installation by the same code instead of three
 * drifting copies of the same list.
 *
 * Why a contract exists at all: a DSH plugin rides on upstream internals
 * (service keys, client slot names, composition-row semantics) that carry no
 * semver promise. An npm range therefore promises far more than the code was
 * ever verified against; the allowlist below promises exactly what CI has run.
 *
 * Replace the package lists below with the packages YOUR plugin actually
 * couples to. They must be declared in `peerDependencies` at exactly these
 * versions — `pnpm compat:check` enforces that.
 *
 * @module dsh-fusion-preset/compat/dsh-version
 */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The releases this plugin is verified against, as EXACT version strings.
 *
 * Not a semver range, on purpose: a range is a prediction about releases that
 * do not exist yet, and a DSH plugin's coupling to upstream internals makes
 * that prediction unsafe. Adding an entry is always a human act performed after
 * the upgrade smoke passed on that exact version — a green CI run on an
 * unlisted release is evidence, not authorization.
 */
/**
 * Lowest DSH release this plugin targets. It is ON the allowlist only when it
 * has actually been through the verification lane; the floor is recorded
 * separately so documentation never implies a range.
 */
export const MINIMUM_COMPATIBLE_DSH_RELEASE = '0.3.0-rc.1'

/** Releases this repository has actually verified, never a range. */
export const SUPPORTED_DSH_RELEASES = ['0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5'] as const

/** One release this plugin claims to support. */
export type SupportedDshRelease = typeof SUPPORTED_DSH_RELEASES[number]

/**
 * Packages whose absence means this plugin cannot function at all. The plugin
 * prefers the agent, session and tool-dispatch packages because almost every
 * host-side plugin couples to them; trim or extend the list for the behavior
 * this plugin actually implements.
 */
export const REQUIRED_CORE_PACKAGES = [
  '@deepseek-ai/dsh-agent',
  '@deepseek-ai/dsh-session',
  '@deepseek-ai/dsh-session-store',
  '@deepseek-ai/dsh-tools',
] as const

/**
 * Packages a full composition provides and a minimal one legitimately omits.
 * Absence is fine; a version that DISAGREES with the required packages is not —
 * that is the mixed-installation failure this contract exists to catch.
 */
export const OPTIONAL_CORE_PACKAGES = [
  '@deepseek-ai/dsh-agent-instructions',
  '@deepseek-ai/dsh-agent-preset-registry',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-commands',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-session-data',
  '@deepseek-ai/dsh-session-query',
  '@deepseek-ai/dsh-session-stats',
  '@deepseek-ai/dsh-subagent',
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-token-meter',
  '@deepseek-ai/dsh-tool-registry-ptc',
  '@deepseek-ai/dsh-user-approval',
  '@deepseek-ai/dsh-util-values',
  '@deepseek-ai/dsh-workspace',
] as const

/**
 * The optional packages this plugin loads itself at run time, through dynamic
 * `import()`s inside this package's own modules. The copy this module resolves
 * IS the copy that would execute, so every resolvable hit testifies — a
 * private copy inside this package's own tree genuinely loads, and a version
 * that disagrees with the host is a real mixed installation, not a phantom.
 *
 * The plugin dynamically imports them only from a mounted row, so an absent
 * package degrades that feature instead of failing the plugin.
 */
export const RUNTIME_OPTIONAL_PACKAGES = [
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-user-approval',
] as const

/**
 * The optional packages this plugin consumes only as mounted host services or
 * ambient types — it never imports them, so a copy inside this package's own
 * tree can never execute. The only version that testifies is the one the
 * COMPOSITION resolves (the installation or the profile): a resolution that
 * lands inside this package's own root is a private development or bundled
 * copy and must be reported absent — otherwise a `link:`-installed checkout
 * whose devDependencies carry a newer release phantom-mixes every supported
 * host it is developed against.
 */
export const HOST_SERVICE_PACKAGES = [
  '@deepseek-ai/dsh-agent-instructions',
  '@deepseek-ai/dsh-agent-preset-registry',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-commands',
  '@deepseek-ai/dsh-session-data',
  '@deepseek-ai/dsh-session-query',
  '@deepseek-ai/dsh-session-stats',
  '@deepseek-ai/dsh-subagent',
  '@deepseek-ai/dsh-system-prompt',
  '@deepseek-ai/dsh-token-meter',
  '@deepseek-ai/dsh-tool-registry-ptc',
  '@deepseek-ai/dsh-util-values',
  '@deepseek-ai/dsh-workspace',
] as const

/** Every package the contract inspects, required first. */
export const CORE_PACKAGES = [...REQUIRED_CORE_PACKAGES, ...OPTIONAL_CORE_PACKAGES] as const

/** How this plugin reacts to an installation it does not support. */
export type CompatEnforcement = 'enforce' | 'warn'

/** The environment variable that relaxes the gate. */
export const COMPAT_ENFORCEMENT_ENV = 'DSH_FUSION_PRESET_COMPAT'

/** One inspected package and the version actually resolved for it. */
export interface InspectedPackage {
  /** The package specifier. */
  readonly name: string
  /** The resolved `version`, or `undefined` when the package is not installed. */
  readonly version: string | undefined
  /** Whether absence alone is a failure. */
  readonly required: boolean
}

/**
 * Why an installation was accepted or rejected.
 *
 * - `supported` — one release, and it is on the allowlist.
 * - `incomplete` — a required package could not be resolved.
 * - `mixed` — the installed core packages do not agree on one release.
 * - `unsupported` — one release, but not on the allowlist.
 */
export type CompatVerdict = 'supported' | 'incomplete' | 'mixed' | 'unsupported'

/** The judgement passed on one installation. */
export interface CompatReport {
  /** The verdict. */
  readonly verdict: CompatVerdict
  /** The single release every inspected package agreed on; absent unless they did. */
  readonly release: string | undefined
  /** Every inspected package, in {@link CORE_PACKAGES} order. */
  readonly packages: readonly InspectedPackage[]
  /** Operator-facing explanation, ready to log or print verbatim. */
  readonly message: string
}

/** Reads the installed version of one package, or `undefined` when absent. */
export type VersionReader = (packageName: string) => string | undefined

/**
 * Resolve one package's `package.json` path through a require, or `undefined`
 * when it cannot be resolved. The path — not just the version — matters: the
 * caller needs to know WHERE the copy lives to judge whether it belongs to the
 * inspected installation.
 * @param require - the require to resolve through.
 * @param packageName - the package to locate.
 * @returns the manifest path, or `undefined`.
 * @internal
 */
export function resolvePackageJson(require: NodeRequire, packageName: string): string | undefined {
  try {
    return require.resolve(`${packageName}/package.json`)
  } catch {
    return undefined
  }
}

/**
 * Read `version` off a resolved manifest path; a broken manifest is absent.
 * @internal
 * @param manifestPath - resolved path of one package manifest.
 * @returns the declared version string, or `undefined` when the manifest is unreadable or unversioned.
 */
export function versionOfManifest(manifestPath: string): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: unknown }
    return typeof manifest.version === 'string' ? manifest.version : undefined
  } catch {
    return undefined
  }
}

/**
 * The second resolution anchor: a require rooted at the installed
 * `@deepseek-ai/dsh` meta package. Host-internal packages that never appear as
 * plugin peers are only reachable this way.
 * @param require - this module's require, used to locate the meta package.
 * @returns the host-rooted require, or `undefined` when `dsh` itself cannot be
 *   resolved.
 * @internal
 */
export function hostAnchorRequire(require: NodeRequire): NodeRequire | undefined {
  const anchor = resolvePackageJson(require, '@deepseek-ai/dsh')
  return anchor === undefined ? undefined : createRequire(anchor)
}

/**
 * This package's own install root — the boundary between a copy that belongs
 * to the inspected installation and a private copy only this package can see.
 * @param require - this module's require; self-reference through the package's
 *   `exports` is tried first, then a walk up from this module's file.
 * @param moduleDir - directory the upward walk starts from: this module's own
 *   directory in production.
 * @returns the package root, or `undefined` when neither anchor works.
 * @internal
 */
export function pluginRootAt(require: NodeRequire, moduleDir: string): string | undefined {
  // In this repository's pnpm workspace, host-service packages are installed at
  // the workspace root. That root is the plugin's private build tree for this
  // purpose: counting its dev copies would report a mixed installation from a
  // linked checkout alone. Detect that layout before falling back to the
  // installed bundle root, which has no workspace marker.
  let dir = moduleDir
  while (true) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      const bundleManifest = join(dir, 'packages', 'bundle', 'package.json')
      if (existsSync(bundleManifest)) {
        try {
          const name = (JSON.parse(readFileSync(bundleManifest, 'utf8')) as { name?: unknown }).name
          if (name === 'dsh-fusion-preset') return dir
        } catch {
          // A malformed workspace manifest is not an install root; keep looking.
        }
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  try {
    return dirname(require.resolve('dsh-fusion-preset/package.json'))
  } catch {
    dir = moduleDir
    while (true) {
      const manifestPath = join(dir, 'package.json')
      if (existsSync(manifestPath)) {
        try {
          const name = (JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown }).name
          if (name === 'dsh-fusion-preset') return dir
        } catch {
          // Keep walking; a broken manifest is not a usable root.
        }
      }
      const parent = dirname(dir)
      if (parent === dir) return undefined
      dir = parent
    }
  }
}

/**
 * This package's own install root, resolved from this module's directory.
 * @param require - this module's require.
 * @returns the package root, or `undefined` when neither anchor works.
 */
function pluginPackageRoot(require: NodeRequire): string | undefined {
  return pluginRootAt(require, dirname(fileURLToPath(import.meta.url)))
}

/**
 * Whether a resolved manifest path lives inside this package's own root — the
 * mark of a private copy no composition can mount. An unknown root cannot
 * exclude anything, so it answers `false` rather than guessing.
 */
function insidePackageRoot(manifestPath: string, root: string | undefined): boolean {
  return root !== undefined && (manifestPath === root || manifestPath.startsWith(`${root}${sep}`))
}

/**
 * Read one package's declared version through Node resolution.
 *
 * Resolution runs from THIS module — for required and runtime-loaded packages
 * the copy found here is the copy that would execute, which is what makes the
 * answer meaningful: the upstream packages are peer dependencies, so they
 * resolve to the single copy the host provides — the same copy the plugin will
 * call at runtime.
 *
 * {@link HOST_SERVICE_PACKAGES} are different: the plugin never imports them,
 * so a copy inside this package's own tree can never execute, and counting it
 * would report a mixed installation out of a linked checkout's devDependencies
 * alone. Only a hit OUTSIDE this package's root — a copy the composition could
 * mount — testifies; when this module cannot reach the package at all, the
 * `@deepseek-ai/dsh` host manifest supplies a second anchor for host-internal
 * packages that are never plugin peers.
 *
 * A package that cannot be resolved in either place is reported absent rather
 * than throwing, because "not installed" is a legitimate answer for every
 * optional package.
 * @param packageName - the package to inspect.
 * @returns the declared version, or `undefined` when the package or its
 *   manifest cannot be resolved.
 */
export function readInstalledVersion(packageName: string): string | undefined {
  return resolveInstalledVersion(packageName, createRequire(import.meta.url))
}

/**
 * Resolve one installed package's version through one require and one
 * self-root boundary.
 * @internal
 * @param packageName - the package to inspect.
 * @param require - the require to resolve through.
 * @param root - this package's own install root; when omitted, it is resolved
 *   from the require only for a host-service package, the one branch that needs
 *   the boundary.
 * @returns the declared version, or `undefined` when no copy outside the root
 *   testifies.
 */
export function resolveInstalledVersion(
  packageName: string,
  require: NodeRequire,
  root?: string,
): string | undefined {
  if (!(HOST_SERVICE_PACKAGES as readonly string[]).includes(packageName)) {
    const hit = resolvePackageJson(require, packageName)
    return hit === undefined ? undefined : versionOfManifest(hit)
  }
  const pluginRoot = root ?? pluginPackageRoot(require)
  const selfHit = resolvePackageJson(require, packageName)
  if (selfHit !== undefined && !insidePackageRoot(selfHit, pluginRoot)) return versionOfManifest(selfHit)
  const host = hostAnchorRequire(require)
  const hostHit = host === undefined ? undefined : resolvePackageJson(host, packageName)
  return hostHit === undefined || insidePackageRoot(hostHit, pluginRoot) ? undefined : versionOfManifest(hostHit)
}

/**
 * Judge one installation against the contract.
 *
 * The three checks run in this order, and the first failure wins, because each
 * later check would report nonsense about an installation that failed an
 * earlier one: a missing required package has no version to compare, and a
 * mixed installation has no single version to look up in the allowlist.
 * @param readVersion - version reader; defaults to Node resolution. Tests and
 *   the static checker pass their own.
 * @returns the report; never throws.
 */
export function classifyInstallation(readVersion: VersionReader = readInstalledVersion): CompatReport {
  const packages: InspectedPackage[] = CORE_PACKAGES.map(name => ({
    name,
    version: readVersion(name),
    required: (REQUIRED_CORE_PACKAGES as readonly string[]).includes(name),
  }))

  const missing = packages.filter(entry => entry.required && entry.version === undefined)
  if (missing.length > 0) {
    return report('incomplete', undefined, packages, [
      'dsh-fusion-preset: required DSH packages are not installed.',
      '',
      ...missing.map(entry => `  missing: ${entry.name}`),
    ])
  }

  const releases = [...new Set(packages.flatMap(entry => (entry.version === undefined ? [] : [entry.version])))].sort()
  return judgeReleaseSet(releases, packages)
}

/**
 * Judge the distinct installed releases of one installation whose required
 * packages were all resolved.
 * @internal
 * @param releases - distinct installed release strings, sorted.
 * @param packages - the inspected inventory, carried into the report.
 * @returns the judgement for exactly this release set.
 */
export function judgeReleaseSet(releases: readonly string[], packages: readonly InspectedPackage[]): CompatReport {
  const [release, ...extra] = releases
  if (release === undefined) {
    // Unreachable while REQUIRED_CORE_PACKAGES is non-empty: the missing check
    // above already returned. Kept so the type narrows without a cast.
    return report('incomplete', undefined, packages, ['dsh-fusion-preset: no DSH package could be inspected.'])
  }
  if (extra.length > 0) {
    return report('mixed', undefined, packages, [
      'dsh-fusion-preset: this installation mixes several DSH releases.',
      '',
      'The core packages this plugin couples to must agree on one upstream release;',
      'a mixed installation means the plugin would work against two incompatible',
      'upstream shapes at once. Align every @deepseek-ai/dsh* package on one release.',
      '',
      `  releases found: ${releases.join(', ')}`,
    ])
  }
  if (!(SUPPORTED_DSH_RELEASES as readonly string[]).includes(release)) {
    return report('unsupported', release, packages, [
      `dsh-fusion-preset: DSH ${release} is not a supported release.`,
      '',
      'This plugin rides on pre-stable upstream internals that make no semver',
      'promise, so it refuses to run on a release it has never been verified',
      'against rather than guess at that shape.',
      '',
      `  supported: ${SUPPORTED_DSH_RELEASES.join(', ')}`,
      `  installed: ${release}`,
    ])
  }
  return report('supported', release, packages, [`dsh-fusion-preset: DSH ${release} is a supported release.`])
}

/**
 * Read the enforcement mode.
 *
 * `warn` exists for exactly one caller: the upgrade smoke, which must run the
 * whole behavior matrix against a release that is deliberately NOT on the
 * allowlist yet — that run is how a release earns its place on the list. It is
 * not a production escape hatch, and the warning says so.
 * @param env - the environment to read; defaults to this process's.
 * @returns `warn` only when explicitly requested, `enforce` otherwise.
 */
export function compatEnforcement(env: Record<string, string | undefined> = process.env): CompatEnforcement {
  return env[COMPAT_ENFORCEMENT_ENV] === 'warn' ? 'warn' : 'enforce'
}

/** Compose a report, appending the package inventory and the recovery pointer. */
function report(
  verdict: CompatVerdict,
  release: string | undefined,
  packages: readonly InspectedPackage[],
  lines: readonly string[],
): CompatReport {
  const body = verdict === 'supported'
    ? [...lines]
    : [
        ...lines,
        '',
        'Inspected packages:',
        ...packages.map(entry => `  ${entry.name} ${entry.version ?? '(not installed)'}`),
        '',
        'See the package README support matrix for the supported DSH releases.',
      ]
  return { verdict, release, packages, message: body.join('\n') }
}