/**
 * Independent-process fault-injection child for the exact stale-lock takeover
 * removal window. It is intentionally separate from lock-phase.ts: the child
 * must die before it can emit the normal phase report.
 *
 * @module scripts/m3/lock-takeover-crash-phase
 */

import { writeFileSync } from 'node:fs'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'

const dbPath = process.env.M3_LOCK_DB ?? ''
if (dbPath === '') throw new Error('M3_LOCK_DB is required')

// Report that the child is about to enter the synchronous open. There is no
// report after this point: a correct injection terminates the process inside
// the takeover cleanup window itself.
writeFileSync(dbPath + '.fault-child-ready', String(process.pid))
FusionDatabase.open({
  path: dbPath,
  faultInjection: {
    afterStaleLockReap: () => {
      process.kill(process.pid, 'SIGKILL')
    },
  },
})
