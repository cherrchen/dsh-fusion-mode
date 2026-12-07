/**
 * Real parked child that never publishes a marker.
 *
 * Used to prove the harness reports a missing marker instead of inventing a
 * boundary, and that a live child is still terminated without a real-kill claim.
 *
 * @module tests/fixtures/m8-b3-crash-harness/park-without-marker
 */

const gate = new Int32Array(new SharedArrayBuffer(4))
Atomics.wait(gate, 0, 0, 600_000)
throw new Error('the parent did not kill the parked fixture child')
