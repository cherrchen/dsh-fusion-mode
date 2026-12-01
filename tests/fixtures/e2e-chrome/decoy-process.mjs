#!/usr/bin/env node
/**
 * Unrelated long-lived process used to prove that a cleanup never signals a
 * process it cannot prove it owns. Its command line carries a caller-provided
 * token (for example --user-data-dir=<path>) but it is not part of any managed
 * browser run.
 *
 * @module tests/fixtures/e2e-chrome/decoy-process
 */

setInterval(() => { /* stay alive until the test kills this process */ }, 1000)
