/**
 * Build faces of the single published `dsh-fusion-preset` package:
 *
 * - the **host** face (ESM, `platform: 'node'`) with upstream DSH and Cordis
 *   left external, because the host provides exactly one instance of each
 *   service-definition package and of Cordis;
 * - the **browser** face (CJS, `platform: 'browser'`) emitted as the client
 *   module loader's closure factory — the only artifact shape the Web client
 *   accepts.
 *
 * The workspace packages (`@dsh-fusion-preset/{contracts,host,client}`) are
 * private build inputs and are INLINED into these artifacts. The published
 * tarball therefore has no runtime dependency on them.
 *
 * @module packages/bundle/tsdown.config
 */

import { readFileSync } from 'node:fs'
import { defineConfig, type UserConfig } from 'tsdown'

interface Manifest {
  name: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

const manifest = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as Manifest
const PACKAGE_NAME = manifest.name

/**
 * Build facts the browser bundle's About section reports.
 *
 * They come from the published manifest, so the version and the supported DSH
 * release can never drift from what the package actually declares.
 */
function buildInfoOf(source: Manifest): { pluginVersion: string; dshSupport: string } {
  const ranges = [...new Set(Object.entries(source.peerDependencies ?? {})
    .filter(([name]) => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'))
    .map(([, range]) => range))]
  return {
    pluginVersion: String((source as { version?: string }).version ?? '0.0.0'),
    dshSupport: ranges.length === 0 ? 'unknown' : ranges.join(', '),
  }
}

const BUILD_INFO = buildInfoOf(manifest)

// Production packages stay external: the host provides exactly one instance of
// each service-definition package and of Cordis, so bundling our own copy would
// fork the Service identity.
const productionPackages = new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.peerDependencies ?? {}),
  ...Object.keys(manifest.optionalDependencies ?? {}),
])

/** Private workspace packages are build inputs and are always inlined. */
const WORKSPACE_PACKAGE = /^@dsh-fusion-preset\//

/**
 * Module-table specifiers the browser bundle may import at runtime. React and
 * Cordis are shared identities the shell seeds; the client packages below are
 * provided by the composed client graph. Anything else — including this
 * package's own modules — is inlined.
 */
const CLIENT_EXTERNALS = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-slots',
])

const hostConfig: UserConfig = {
  name: PACKAGE_NAME,
  entry: {
    index: 'src/index.ts',
    compat: 'src/compat.ts',
    service: 'src/service.ts',
    mode: 'src/mode.ts',
    role: 'src/role.ts',
    'collab-tools': 'src/collab-tools.ts',
  },
  tsconfig: 'tsconfig.build.json',
  outDir: 'lib',
  format: 'esm',
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  // Declarations are assembled from the workspace tsc outputs; bundling
  // declaration graphs through rolldown-plugin-dts is what OOMs small machines.
  dts: false,
  clean: false,
  deps: {
    neverBundle: (specifier: string) => productionPackages.has(packageName(specifier)),
    alwaysBundle: (specifier: string) => WORKSPACE_PACKAGE.test(specifier),
  },
}

const clientConfig: UserConfig = {
  name: `${PACKAGE_NAME}/client`,
  entry: { client: 'src/client/index.ts' },
  tsconfig: 'tsconfig.build.json',
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  sourcemap: true,
  clean: false,
  deps: {
    neverBundle: (specifier: string) => CLIENT_EXTERNALS.has(specifier),
    alwaysBundle: (specifier: string) => !CLIENT_EXTERNALS.has(specifier),
  },
  // Browser bundles inline libraries that probe the bundler's environment
  // variables; the substitutions keep the closure factory from throwing on a
  // bare `process` or `import.meta` reference.
  define: {
    __DSH_FUSION_BUILD__: JSON.stringify(BUILD_INFO),
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env.MODE': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env': JSON.stringify({ MODE: process.env.NODE_ENV ?? 'production' }),
  },
  outputOptions: {
    entryFileNames: 'client.js',
    // The module loader's contract: a factory registered under the exact
    // package name, with a synchronous `require` for the module table.
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PACKAGE_NAME)}, factory: (require) => {`,
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

/** Build face selected by the orchestrator: one JS face per child process. */
const FACE = process.env.DSH_BUNDLE_FACE === 'client' ? 'client' : process.env.DSH_BUNDLE_FACE === 'host' ? 'host' : 'all'

export default defineConfig(FACE === 'client' ? [clientConfig] : FACE === 'host' ? [hostConfig] : [hostConfig, clientConfig])
function packageName(specifier: string): string {
  if (!specifier.startsWith('@')) return specifier.split('/')[0] ?? specifier
  return specifier.split('/').slice(0, 2).join('/')
}