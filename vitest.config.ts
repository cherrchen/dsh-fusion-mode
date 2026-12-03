import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { coverageOptions } from './scripts/coverage/vitest-coverage-options.mjs'

/**
 * Workspace source aliases.
 *
 * The workspace packages are private build inputs, not installed packages, so
 * the test runner has to resolve them the same way `tsc` does through
 * `tsconfig.base.json` `paths`. Without these aliases a bare
 * `@dsh-fusion-mode/contracts` import inside the source under test would be
 * externalized and its exports would arrive empty.
 */
const workspace = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@dsh-fusion-mode/contracts': workspace('./packages/contracts/src/index.ts'),
      '@dsh-fusion-mode/client': workspace('./packages/client/src/index.ts'),
    },
  },
  test: {
    exclude: ['node_modules/**', 'evidence/**'],
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx', 'tests/**/*.e2e.ts'],
    pool: 'forks',
    testTimeout: 30_000,
    // Coverage is off unless the run passes --coverage; the option block is
    // derived from scripts/coverage/scope.manifest.json so the reported
    // denominator can never silently diverge from the declared scope.
    coverage: coverageOptions(),
  },
})
