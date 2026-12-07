/**
 * Real child that publishes a malformed marker and then parks.
 *
 * The parent must refuse the marker as evidence, classify the case as a harness
 * error and still terminate the child.
 *
 * @module tests/fixtures/m8-b3-crash-harness/invalid-marker-child
 */

import { writeFileSync } from 'node:fs'

// runCase spawns <driver> crash <caseId> <databasePath> <markerPath>; the
// fixture is also usable standalone with the marker path as its last argument.
const markerPath = process.argv[5] ?? process.argv[2]
if (markerPath === undefined) process.exit(2)
writeFileSync(markerPath, JSON.stringify({ invalid: 'not-a-crash-marker' }) + '\n')
const gate = new Int32Array(new SharedArrayBuffer(4))
Atomics.wait(gate, 0, 0, 600_000)
throw new Error('the parent did not kill the malformed-marker fixture child')
