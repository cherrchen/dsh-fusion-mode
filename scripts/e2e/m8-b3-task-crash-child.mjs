/**
 * Child process for the M8-B3 task-persistence SIGKILL matrix.
 *
 * Every fixture and target operation uses the built production FusionCoordinator
 * and FusionStore against a real SQLite file. The scenario library wraps only the
 * store's transaction entry point: a `before` wrapper parks inside the
 * transaction before its body runs (SQLite has not committed), and an `after`
 * wrapper parks after the production transaction returns (SQLite has committed).
 * No production code, persistence method, SQL statement, or native effect is
 * replaced.
 *
 * The parent, never this process, sends SIGKILL; importing this module only
 * loads the library and never starts a scenario.
 *
 * @module scripts/e2e/m8-b3-task-crash-child
 */

import { runCrashChildCli } from '../lib/m8-b3-task-crash-scenario.mjs'

await runCrashChildCli(import.meta.url, process.argv)
