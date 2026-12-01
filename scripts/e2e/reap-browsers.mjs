#!/usr/bin/env node
/**
 * Targeted recovery for a browser run whose parent was killed with SIGKILL.
 *
 * Usage:
 *   node scripts/e2e/reap-browsers.mjs [--root <registry-dir>] [--max-age-ms N] [--all]
 *
 * Every candidate is proven owned before any signal is sent: the Run ID marker
 * inside the profile directory, the --user-data-dir command line, the recorded
 * process group and the DevToolsActivePort must all agree. Leases that cannot
 * be proven are reported as unverified and left untouched. Exit code 0 when
 * every considered lease was reaped or safely skipped, 1 when anything stayed
 * unverified or residual.
 *
 * @module scripts/e2e/reap-browsers
 */

import { reapStaleBrowserRuns } from './browser.mjs'

const args = process.argv.slice(2)
let registryRoot
let maxAgeMs = 10 * 60 * 1000
let force = false
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--root') {
    registryRoot = args[index + 1]
    index += 1
  } else if (arg === '--max-age-ms') {
    maxAgeMs = Number(args[index + 1])
    index += 1
  } else if (arg === '--all') {
    force = true
  } else if (arg === '--help' || arg === '-h') {
    console.log('usage: node scripts/e2e/reap-browsers.mjs [--root <registry-dir>] [--max-age-ms N] [--all]')
    process.exit(0)
  } else {
    console.error('unknown argument: ' + arg)
    process.exit(2)
  }
}

const summary = await reapStaleBrowserRuns({ registryRoot, maxAgeMs, force })
console.log(JSON.stringify(summary, null, 2))
if (!summary.ok) process.exitCode = 1
