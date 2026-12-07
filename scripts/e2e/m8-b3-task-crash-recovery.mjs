/**
 * Real independent-process SIGKILL/recovery matrix for M8-B3 task persistence.
 *
 * Each case starts a fresh child using the built production FusionCoordinator
 * and FusionStore. The parent waits for a deterministic in-transaction or
 * post-commit marker, proves the exact child PID is alive, sends SIGKILL itself,
 * then starts a separate recovery process on the same SQLite file. The evidence
 * writer, the process primitives and the oracle live in
 * `scripts/lib/m8-b3-task-crash-*` so the matrix can also be exercised in-process.
 *
 * Importing this module only loads the library and never starts a run.
 *
 * @module scripts/e2e/m8-b3-task-crash-recovery
 */

import { runCrashRecoveryCli } from '../lib/m8-b3-task-crash-matrix.mjs'

await runCrashRecoveryCli(import.meta.url, process.argv)
