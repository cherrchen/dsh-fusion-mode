/**
 * Real parked child used by the M8-B3 crash-harness process tests.
 *
 * Writes a valid boundary marker for its own PID at the requested path and then
 * parks until the parent SIGKILLs it. It is deliberately not a harness driver:
 * the process primitives must be provable on a child that does nothing else.
 *
 * @module tests/fixtures/m8-b3-crash-harness/park-child
 */

import { writeFileSync } from 'node:fs'

const [, , markerPath] = process.argv
if (markerPath === undefined) {
  console.error('usage: park-child <markerPath>')
  process.exit(2)
}
writeFileSync(markerPath, JSON.stringify({
  mode: 'crash',
  caseId: 'process-fixture',
  phase: 'before-transaction-body',
  pid: process.pid,
  ppid: process.ppid,
  at: new Date().toISOString(),
  messageId: 'native-user-message-m8-b3-process-fixture',
  before: { fixture: true },
}, null, 2) + '\n')
const gate = new Int32Array(new SharedArrayBuffer(4))
Atomics.wait(gate, 0, 0, 600_000)
throw new Error('the parent did not kill the parked fixture child')
