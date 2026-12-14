import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  auditRepositoryScope, isInDomain, main, renderAuditReport, resolveScope, scanIgnoreDirectives, scanIgnoreDirectivesInText,
} from '../../scripts/coverage/scope.mjs'

const temporary: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

function scratch(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'scope-cli-')))
  temporary.push(root)
  return root
}

function gitRepo(files: Record<string, string>): string {
  const root = scratch()
  execFileSync('git', ['init', '-q', root])
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(root, file.split('/').slice(0, -1).join('/') || '.'), { recursive: true })
    writeFileSync(join(root, file), content)
  }
  execFileSync('git', ['-C', root, 'add', '.'])
  execFileSync('git', ['-C', root, '-c', 'user.name=F', '-c', 'user.email=f@example.test', 'commit', '-q', '-m', 'init'])
  return root
}

const baseManifest = () => ({ manifestVersion: 1, domains: [], outOfLanguageScope: [], nonSourceContent: [], plannedScopeDeclarations: [], ignoreDirectivePolicy: { approved: [], directivePatterns: [] } })

describe('scope ignore scanning', () => {
  it('uses the default directive policy, JSX parsing and every comment terminator', () => {
    const root = scratch()
    writeFileSync(join(root, 'a.jsx'), '// v8 ignore next\nconst A = () => <div>text</div>\n')
    writeFileSync(join(root, 'line.js'), '// v8 ignore next')
    writeFileSync(join(root, 'block.js'), '/* v8 ignore next')
    writeFileSync(join(root, 'doc.md'), '// v8 ignore next')
    const defaults = scanIgnoreDirectives(['a.jsx'], {}, root)
    expect(defaults.unapproved).toHaveLength(1)
    expect(scanIgnoreDirectivesInText('// v8 ignore next', { file: 'x.jsx' }).unapproved).toHaveLength(1)
    expect(scanIgnoreDirectivesInText('// v8 ignore next', { file: 'x.js' }).unapproved).toHaveLength(1)
    expect(scanIgnoreDirectivesInText('/* v8 ignore next', { file: 'x.js' }).unapproved).toHaveLength(1)
    expect(scanIgnoreDirectivesInText('// v8 ignore next', { file: 'x.md' }).unapproved).toHaveLength(0)
  })
})

describe('scope classification and audit', () => {
  it('honours excludes and caches planned-scope decisions', () => {
    const manifest = { ...baseManifest(), domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts'], excludes: [{ pattern: 'src/skip/**', reason: 'generated' }] }] }
    expect(isInDomain(manifest, 'product', 'src/ok.ts')).toBe(true)
    expect(isInDomain(manifest, 'product', 'src/skip/no.ts')).toBe(false)
    expect(isInDomain({ ...manifest, domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts'] }] }, 'product', 'src/ok.ts')).toBe(true)
    const root = scratch()
    mkdirSync(join(root, 'src/skip'), { recursive: true })
    writeFileSync(join(root, 'src/ok.ts'), 'export const a = 1\n')
    resolveScope({ manifest, repoRoot: root })
    resolveScope({ manifest, repoRoot: root })
    const planned = {
      ...manifest,
      domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts', 'src/future/**/*.ts'], excludes: [] }],
      plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/future/**/*.ts' }, { kind: 'out-of-language', pattern: 'docs/**' }],
      outOfLanguageScope: [{ pattern: 'docs/**', language: 'markdown', reason: 'docs' }],
    }
    const plannedScope = resolveScope({ manifest: planned, repoRoot: root })
    expect(plannedScope.problems).not.toContainEqual(expect.objectContaining({ kind: 'stale-include', pattern: 'src/future/**/*.ts' }))
  })

  it('skips files whose declared root uses a trailing slash instead of crashing', () => {
    const root = scratch()
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'src/a.ts'), 'export const a = 1\n')
    const scope = resolveScope({ manifest: { ...baseManifest(), domains: [{ id: 'product', label: 'P', roots: ['src/'], includes: ['src/**/*.ts'], excludes: [] }] }, repoRoot: root })
    expect(scope.candidates).toEqual(['src/a.ts'])
    expect(scope.domains[0]).toMatchObject({ included: [], excluded: [] })
  })

  it('requires Git for the repository listing and the audit section', () => {
    expect(() => auditRepositoryScope({ manifest: { ...baseManifest(), wholeRepositoryAudit: {} }, repoRoot: scratch(), files: undefined })).toThrow(/whole-repository audit requires a Git worktree/)
    expect(() => auditRepositoryScope({ manifest: baseManifest(), repoRoot: process.cwd(), files: [] })).toThrow(/no wholeRepositoryAudit/)
  })

  it('classifies executable, data, stale and unclassified files with domain gaps', () => {
    const root = gitRepo({ 'a.ts': 'x\n', 'README.md': 'x\n', 'docs/guide.md': 'x\n', 'src/app.ts': 'x\n' })
    const manifest = {
      ...baseManifest(),
      domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
      outOfLanguageScope: [{ pattern: 'docs/**', language: 'markdown', reason: 'docs' }],
      wholeRepositoryAudit: {
        executableExtensions: ['.ts'],
        exclusions: [{ id: 'readme', kind: 'data', patterns: ['README.md'] }],
        categories: [
          { id: 'source', kind: 'executable', patterns: ['src/**'], statisticalDomain: { domain: 'product', role: 'included' } },
          { id: 'docs', kind: 'data', patterns: ['docs/**'], statisticalDomain: { role: 'out-of-language' } },
        ],
      },
    }
    const report = auditRepositoryScope({ manifest, repoRoot: root, files: ['README.md', 'docs/guide.md', 'src/app.ts', 'loose.ts', 'unknown.json'] })
    expect(report.problems.map(problem => problem.kind)).toEqual(expect.arrayContaining(['unclassified', 'unclassified-content']))
    const gaps = auditRepositoryScope({ manifest, repoRoot: root, files: ['src/app.ts'], verifyDomains: true })
    expect(Array.isArray(gaps.problems)).toBe(true)
    const gapManifest = {
      ...manifest,
      domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts'], excludes: [] }],
      wholeRepositoryAudit: {
        executableExtensions: ['.ts'],
        categories: [{ id: 'source', kind: 'executable', patterns: ['src/**'], statisticalDomain: { domain: 'ghost', role: 'included' } }],
      },
    }
    const unknownDomain = auditRepositoryScope({ manifest: gapManifest, repoRoot: root, files: ['src/app.ts'] })
    expect(unknownDomain.problems).toContainEqual(expect.objectContaining({ kind: 'domain-gap', direction: 'not-in-domain' }))
    const uncounted = auditRepositoryScope({ manifest: { ...manifest, domains: [] }, repoRoot: root, files: ['src/app.ts', 'docs/guide.md'] })
    expect(Array.isArray(uncounted.problems)).toBe(true)
    const noPatterns = auditRepositoryScope({ manifest: { ...manifest, wholeRepositoryAudit: { categories: [{ id: 'empty', kind: 'data' }] } }, repoRoot: root, files: [] })
    expect(noPatterns.categories[0].patterns).toEqual([])
    const noCategories = auditRepositoryScope({ manifest: { ...manifest, wholeRepositoryAudit: { exclusions: [] } }, repoRoot: root, files: [] })
    expect(noCategories.categories).toEqual([])
    const excludedGap = auditRepositoryScope({
      manifest: {
        ...manifest,
        domains: [{ id: 'product', label: 'P', roots: ['src'], includes: ['src/**/*.ts'], excludes: [{ pattern: 'src/**', reason: 'generated' }] }],
        outOfLanguageScope: [],
        wholeRepositoryAudit: { executableExtensions: ['.ts'], categories: [{ id: 'source', kind: 'executable', patterns: ['src/**'], statisticalDomain: { domain: 'product', role: 'included' } }] },
      },
      repoRoot: root,
      files: ['src/app.ts'],
    })
    expect(excludedGap.problems).toContainEqual(expect.objectContaining({ direction: 'not-in-category', role: 'excluded' }))
    const outOfLanguageGap = auditRepositoryScope({
      manifest: {
        ...manifest,
        domains: [{ id: 'product', label: 'P', roots: ['src', 'docs'], includes: ['src/**/*.ts', 'docs/**'], excludes: [] }],
        outOfLanguageScope: [{ pattern: 'docs/**', language: 'markdown', reason: 'docs' }],
        wholeRepositoryAudit: { executableExtensions: ['.ts'], categories: [{ id: 'docs', kind: 'data', patterns: ['docs/**'], statisticalDomain: { domain: 'product', role: 'included' } }] },
      },
      repoRoot: root,
      files: ['docs/guide.md'],
    })
    expect(outOfLanguageGap.problems).toContainEqual(expect.objectContaining({ direction: 'not-in-category', role: 'out-of-language' }))
  })

  it('renders excluded categories and audit problems', () => {
    const lines = renderAuditReport({
      counts: { totalFiles: 2, executableFiles: 1, nonExecutableFiles: 1, classifiedFiles: 1, excludedFiles: 1, unclassifiedFiles: 0, pendingPlannedPatterns: 0, plannedPatterns: 0 },
      categories: [{ id: 'readme', fileCount: 1, excluded: true }],
      problems: [{ kind: 'x' }],
    }, [{ kind: 'scope' }] as never).join('\n')
    expect(lines).toContain('readme: 1 files [excluded: no reason]')
    expect(lines).toContain('domain scope problems: 1')
    expect(lines).toContain('audit problems: 1')
  })
})

describe('scope CLI', () => {
  it('refuses unknown arguments and reports both output modes', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const previous = process.exitCode
    const root = gitRepo({ 'README.md': 'x\n' })
    const manifest = { ...baseManifest(), wholeRepositoryAudit: { exclusions: [], categories: [{ id: 'readme', kind: 'data', patterns: ['README.md'] }] } }
    try {
      process.exitCode = undefined
      main(['--bogus'])
      expect(process.exitCode).toBe(2)
      expect(error).toHaveBeenCalled()
      process.exitCode = undefined
      main(['--json'], { manifest, repoRoot: root })
      expect(process.exitCode).toBe(0)
      process.exitCode = undefined
      main([], { manifest, repoRoot: root })
      expect(process.exitCode).toBe(0)
      expect(log.mock.calls.some(call => String(call[0]).includes('scope audit: OK'))).toBe(true)
      const failing = gitRepo({ 'README.md': 'x\n' })
      process.exitCode = undefined
      main([], { manifest: { ...baseManifest(), wholeRepositoryAudit: { categories: [] } }, repoRoot: failing })
      expect(process.exitCode).toBe(2)
    } finally {
      log.mockRestore()
      error.mockRestore()
      process.exitCode = previous
    }
  })

  it('executes the module bootstrap in-process', async () => {
    const modulePath = fileURLToPath(new URL('../../scripts/coverage/scope.mjs', import.meta.url))
    const originalArgv = process.argv.slice()
    const originalExitCode = process.exitCode
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      process.exitCode = undefined
      process.argv = [process.execPath, modulePath, '--bogus']
      vi.resetModules()
      await import('../../scripts/coverage/scope.mjs')
      expect(process.exitCode).toBe(2)
      expect(error).toHaveBeenCalled()
    } finally {
      process.argv = originalArgv
      process.exitCode = originalExitCode
      error.mockRestore()
    }
  })
})
