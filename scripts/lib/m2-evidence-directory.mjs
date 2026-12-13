import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** Keep the standalone evidence layout and reserve a fresh collector directory. */
export function createM2EvidenceDirectory(repoRoot, runId, coverageDirectory) {
  const directory = coverageDirectory ?? join(repoRoot, 'evidence', 'm2', 'g2-08-09', runId)
  mkdirSync(directory, { recursive: coverageDirectory === undefined })
  return directory
}
