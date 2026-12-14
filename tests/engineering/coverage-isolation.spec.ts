import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { main as manifestMain } from '../../scripts/coverage/run-manifest.mjs'
import { executeRun, main as runMain } from '../../scripts/coverage/run.mjs'

const realCoverage = join(process.cwd(), 'coverage')
let before: Record<string, string> | null = null

/**
 * Content digest of every report file below one directory, or null when absent.
 *
 * `.tmp/` is the active coverage provider's staging area when the suite itself
 * runs under `--coverage`; that writer is the runner, not a test. Test-side
 * changes to the sealed report files are still detected.
 */
function digestTree(root: string): Record<string, string> | null {
  if (!existsSync(root)) return null
  const entries: Record<string, string> = {}
  const visit = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name)
      const relativePath = relative(root, path)
      if (relativePath === '.tmp' || relativePath.startsWith('.tmp' + sep)) continue
      if (statSync(path).isDirectory()) visit(path)
      else entries[relativePath] = createHash('sha256').update(readFileSync(path)).digest('hex')
    }
  }
  visit(root)
  return entries
}

beforeAll(() => { before = digestTree(realCoverage) })

afterAll(() => {
  // Every coverage spec must leave the in-tree report directory exactly as it
  // found it; report writers only ever receive a temporary repository root.
  expect(digestTree(realCoverage)).toEqual(before)
})

/** Create the minimal isolated checkout a coverage run identity needs. */
function scratchCheckout(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coverage-isolation-')))
  execFileSync('git', ['init', '-q', root], { stdio: 'ignore' })
  mkdirSync(join(root, 'scripts/coverage'), { recursive: true })
  writeFileSync(join(root, 'scripts/coverage/scope.manifest.json'), JSON.stringify({
    manifestVersion: 1, measurement: { provider: 'v8', tool: '@vitest/coverage-v8' },
    domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [],
    ignoreDirectivePolicy: { approved: [], directivePatterns: [] },
    wholeRepositoryAudit: { executableExtensions: [], exclusions: [], categories: [] },
  }))
  mkdirSync(join(root, 'tests'), { recursive: true })
  writeFileSync(join(root, 'tests/x.spec.ts'), 'export const synthetic = true\n')
  return root
}

describe('in-tree coverage isolation', () => {
  it('writes a coverage run only below its recorded temporary repository root', async () => {
    const root = scratchCheckout()
    const observed = digestTree(realCoverage)
    const counts = {
      numTotalTestSuites: 1, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
      numPendingTests: 0, numTodoTests: 0, success: true,
      testResults: [{ name: join(root, 'tests/x.spec.ts'), status: 'passed', assertionResults: [{ title: 'ok', status: 'passed' }] }],
    }
    try {
      const result = await executeRun({
        repoRoot: root, reportDir: 'coverage',
        spawnVitest: async ({ reportDir }) => {
          writeFileSync(join(reportDir, 'coverage-final.json'), '{}\n')
          writeFileSync(join(reportDir, 'coverage-summary.json'), '{}\n')
          writeFileSync(join(reportDir, 'vitest-results.json'), JSON.stringify(counts))
          return { exitCode: 0, signal: null, spawnError: null }
        },
      })
      expect(result.manifest?.status).toBe('sealed')
      expect((await runMain(['--print-identity', '--report-dir', 'coverage'], { repoRoot: root }))).toBe(0)
      manifestMain(['--verify', '--report-dir', 'coverage'], { repoRoot: root })
      expect(process.exitCode).toBe(0)
    } finally {
      process.exitCode = undefined
      rmSync(root, { recursive: true, force: true })
    }
    expect(digestTree(realCoverage)).toEqual(observed)
  })
})
