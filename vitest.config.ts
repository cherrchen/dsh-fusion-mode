import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { coverageOptions } from './scripts/coverage/vitest-coverage-options.mjs'

/**
 * Workspace source aliases.
 *
 * The workspace packages are private build inputs, not installed packages, so
 * the test runner has to resolve them the same way `tsc` does through
 * `tsconfig.base.json` `paths`. Without these aliases a bare
 * `@dsh-fusion-preset/contracts` import inside the source under test would be
 * externalized and its exports would arrive empty.
 */
const workspace = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@dsh-fusion-preset/contracts': workspace('./packages/contracts/src/index.ts'),
      '@dsh-fusion-preset/client': workspace('./packages/client/src/index.ts'),
      // The published primitives bundle carries its leaf dependencies (clsx,
      // the markdown/highlighting chain) as unbundled bare imports that the
      // real application resolves through its own module loader; they are not
      // installed in this workspace. Tests that exercise the real upstream
      // components resolve the same implementation by source file instead,
      // with the one missing leaf utility substituted by an equivalent shim.
      // The `/client` subpath moved to its own entry point in rc.4; it resolves
      // to the same real source module as the package root.
      '@deepseek-ai/dsh-client-ui-primitives/client': workspace('./tests/support/primitives-real.ts'),
      '@deepseek-ai/dsh-client-ui-primitives': workspace('./tests/support/primitives-real.ts'),
      // The published snapshot-store engine carries zustand and immer the same
      // way; the settings form model resolves this equivalent implementation.
      '@deepseek-ai/dsh-client-store': workspace('./tests/support/client-store.ts'),
      'clsx': workspace('./tests/support/clsx.ts'),
    },
  },
  test: {
    exclude: ['node_modules/**', 'evidence/**'],
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx', 'tests/**/*.e2e.ts'],
    pool: 'forks',
    // Windows process-identity probes spawn PowerShell (~1.5-2 s each, hard
    // floor); real subprocess and browser lanes legitimately chain dozens of
    // them, so the POSIX budget is unreachable there without hiding real
    // stalls behind it. 120 s still fails a genuinely wedged test.
    testTimeout: process.platform === 'win32' ? 120_000 : 30_000,
    hookTimeout: process.platform === 'win32' ? 60_000 : 10_000,
    // Coverage is off unless the run passes --coverage; the option block is
    // derived from scripts/coverage/scope.manifest.json so the reported
    // denominator can never silently diverge from the declared scope.
    coverage: coverageOptions(),
  },
})
