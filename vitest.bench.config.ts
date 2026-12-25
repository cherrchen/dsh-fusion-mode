import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/**
 * Benchmark configuration.
 *
 * Benchmarks are intentionally kept out of the unit-test suite: they run
 * minutes-scale loads and write measurement artifacts, so a normal
 * `pnpm test` must not pay for them. `pnpm bench:m8` runs this config.
 */
const workspace = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@dsh-fusion-preset/contracts': workspace('./packages/contracts/src/index.ts'),
      '@dsh-fusion-preset/client': workspace('./packages/client/src/index.ts'),
    },
  },
  test: {
    include: ['tests/bench/**/*.bench.ts'],
    pool: 'forks',
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
})
