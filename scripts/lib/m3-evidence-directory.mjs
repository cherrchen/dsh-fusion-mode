import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** Keep the standalone evidence layout and reserve a fresh collector directory. */
export function createM3EvidenceDirectory(repoRoot, runId, coverageDirectory) {
  const directory = coverageDirectory ?? join(repoRoot, 'evidence', 'm3', 'pf-04-lock', 'run-' + runId)
  mkdirSync(directory, { recursive: coverageDirectory === undefined })
  return directory
}
