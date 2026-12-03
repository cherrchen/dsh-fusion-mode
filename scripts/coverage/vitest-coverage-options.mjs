/**
 * Coverage options derived from the scope manifest.
 *
 * The manifest is the single authority for what a coverage number describes;
 * this bridge keeps the test-runner configuration from becoming a second,
 * silently divergent authority. Includes and excludes are expanded from the
 * manifest, and a mismatch between the two is impossible by construction.
 *
 * @module scripts/coverage/vitest-coverage-options
 */

import { loadManifest } from './scope.mjs'

/**
 * Build the Vitest coverage option block from the scope manifest.
 * @returns the coverage options for the test configuration.
 */
export function coverageOptions() {
  const manifest = loadManifest()
  const include = manifest.domains.flatMap(domain => domain.includes)
  const exclude = manifest.domains.flatMap(domain => (domain.excludes ?? []).map(entry => entry.pattern))
  return {
    provider: manifest.measurement.provider,
    reportsDirectory: './' + manifest.measurement.reportsDirectory,
    reporter: manifest.measurement.reporters,
    include,
    exclude,
    clean: true,
    reportOnFailure: true,
    allowExternal: false,
    skipFull: false,
    thresholds: undefined,
  }
}
