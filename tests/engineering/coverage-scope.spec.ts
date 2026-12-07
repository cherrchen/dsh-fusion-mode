import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  auditRepositoryScope,
  listRepositoryFiles,
  loadManifest,
  renderAuditReport,
  resolveScope,
  scanIgnoreDirectives,
  scanIgnoreDirectivesInText,
} from '../../scripts/coverage/scope.mjs'

const temporary: string[] = []

function scratch(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporary.push(directory)
  return directory
}

afterEach(() => {
  while (temporary.length > 0) {
    const directory = temporary.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

/** Write a file inside a scratch tree, creating parent directories. */
function write(tree: string, relativePath: string, content: string): void {
  const target = join(tree, relativePath)
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, content)
}

interface AuditEntry {
  id: string
  label?: string
  kind: 'executable' | 'data' | 'both'
  patterns: string[]
  plannedPatterns?: string[]
  reason?: string
  statisticalDomain?: { domain: string; role: string }
}

/** Build one audit category entry. */
function category(id: string, kind: AuditEntry['kind'], patterns: string[], extra: Partial<AuditEntry> = {}): AuditEntry {
  return { id, label: id, kind, patterns, ...extra }
}

/** Build a synthetic manifest carrying only the whole-repository audit block. */
function auditManifest(options: {
  categories: AuditEntry[]
  exclusions?: AuditEntry[]
  domains?: unknown[]
}): Record<string, unknown> {
  return {
    wholeRepositoryAudit: {
      version: 1,
      executableExtensions: ['.ts', '.tsx', '.mjs', '.cjs', '.js', '.jsx', '.py', '.sh', '.rb'],
      exclusions: options.exclusions ?? [],
      categories: options.categories,
    },
    domains: options.domains,
  }
}

const dataCategory = category('non-executable-data', 'data', ['**'])

describe('whole-repository audit classification', () => {
  it('classifies every artifact into exactly one auditable category', () => {
    const manifest = auditManifest({
      categories: [
        category('product-source', 'executable', ['packages/*/src/**/*.ts']),
        category('test-fixtures', 'both', ['tests/fixtures/**']),
        category('tests', 'executable', ['tests/**/*.ts']),
        category('scenario-drivers', 'executable', ['scripts/e2e/m6-web.mjs']),
        category('engineering-source', 'executable', ['scripts/*.mjs', 'scripts/coverage/*.mjs']),
        category('other-language-engineering', 'executable', ['scripts/**/*.py'], { plannedPatterns: ['scripts/**/*.sh'] }),
        category('build-test-configuration', 'both', ['vitest.config.ts', 'package.json']),
        category('generated-artifacts', 'both', ['**/dist/**'], { plannedPatterns: ['**/dist/**'] }),
        dataCategory,
      ],
    })
    const files = [
      'README.md',
      'package.json',
      'packages/contracts/src/a.ts',
      'scripts/build.mjs',
      'scripts/coverage/run.mjs',
      'scripts/e2e/m6-web.mjs',
      'scripts/e2e/read-argv.py',
      'tests/engineering/scope.spec.ts',
      'tests/fixtures/host.mjs',
      'vitest.config.ts',
    ]
    const report = auditRepositoryScope({ manifest, files, verifyDomains: false })
    expect(report.problems).toEqual([])
    expect(report.counts.totalFiles).toBe(files.length)
    expect(report.counts.executableFiles).toBe(8)
    expect(report.counts.unclassifiedFiles).toBe(0)
    expect(report.counts.byCategory).toEqual({
      'product-source': 1,
      'test-fixtures': 1,
      tests: 1,
      'scenario-drivers': 1,
      'engineering-source': 2,
      'other-language-engineering': 1,
      'build-test-configuration': 2,
      'generated-artifacts': 0,
      'non-executable-data': 1,
    })
    const totalClassified = Object.values(report.counts.byCategory).reduce((total, count) => total + count, 0)
    expect(totalClassified).toBe(files.length)
  })

  it('reports an executable file outside every category as unclassified', () => {
    const manifest = auditManifest({
      categories: [
        category('product-source', 'executable', ['packages/*/src/**/*.ts']),
        dataCategory,
      ],
    })
    const report = auditRepositoryScope({
      manifest,
      files: ['README.md', 'packages/contracts/src/a.ts', 'scripts/new-area/probe.mjs'],
      verifyDomains: false,
    })
    expect(report.problems).toEqual([{ kind: 'unclassified', file: 'scripts/new-area/probe.mjs', executable: true }])
    expect(report.counts.unclassifiedFiles).toBe(1)
  })

  it('reports .js and .cjs extension escapes that the declaration does not cover', () => {
    const manifest = auditManifest({
      categories: [category('engineering-source', 'executable', ['scripts/*.mjs']), dataCategory],
    })
    const report = auditRepositoryScope({
      manifest,
      files: ['data.json', 'scripts/ok.mjs', 'scripts/tool.js', 'scripts/tool.cjs'],
      verifyDomains: false,
    })
    expect(report.problems).toEqual([
      { kind: 'unclassified', file: 'scripts/tool.cjs', executable: true },
      { kind: 'unclassified', file: 'scripts/tool.js', executable: true },
    ])
  })

  it('detects an unlisted root executable configuration while classifying the known ones', () => {
    const manifest = auditManifest({
      categories: [category('build-test-configuration', 'both', ['vitest.config.ts']), dataCategory],
    })
    const report = auditRepositoryScope({
      manifest,
      files: ['README.md', 'playwright.config.ts', 'vitest.config.ts'],
      verifyDomains: false,
    })
    expect(report.problems).toEqual([{ kind: 'unclassified', file: 'playwright.config.ts', executable: true }])
    expect(report.counts.byCategory['build-test-configuration']).toBe(1)
  })

  it('classifies other-language engineering and rejects an unlisted executable language', () => {
    const manifest = auditManifest({
      categories: [category('other-language-engineering', 'executable', ['scripts/**/*.py', 'scripts/**/*.sh']), dataCategory],
    })
    const report = auditRepositoryScope({
      manifest,
      files: ['README.md', 'scripts/e2e/read-argv.py', 'scripts/m4/gates.sh', 'scripts/tool.rb'],
      verifyDomains: false,
    })
    expect(report.problems).toEqual([{ kind: 'unclassified', file: 'scripts/tool.rb', executable: true }])
    expect(report.counts.byCategory['other-language-engineering']).toBe(2)
  })

  it('classifies generated artifacts even when they carry an executable extension', () => {
    const manifest = auditManifest({
      categories: [
        category('generated-artifacts', 'both', ['**/dist/**', 'coverage/**']),
        dataCategory,
      ],
    })
    const report = auditRepositoryScope({
      manifest,
      files: ['README.md', 'coverage/out.json', 'packages/client/dist/bundle.js', 'src/main.ts'],
      verifyDomains: false,
    })
    expect(report.counts.byCategory['generated-artifacts']).toBe(2)
    expect(report.counts.unclassifiedFiles).toBe(1)
    expect(report.problems).toEqual([{ kind: 'unclassified', file: 'src/main.ts', executable: true }])
  })

  it('classifies reasoned exclusions with their reason and counts them as excluded', () => {
    const manifest = auditManifest({
      categories: [dataCategory],
      exclusions: [
        category('coverage-experiment-programs', 'executable', ['scripts/coverage/experiments/*.mjs'], {
          plannedPatterns: ['scripts/coverage/experiments/*.mjs'],
          reason: 'verification/scenario program',
        }),
        category('coverage-experiment-fixtures', 'both', ['scripts/coverage/experiments/fixtures/**'], {
          plannedPatterns: ['scripts/coverage/experiments/fixtures/**'],
          reason: 'test fixture',
        }),
        category('sp01-poc', 'both', ['scripts/poc/sp01/**'], {
          plannedPatterns: ['scripts/poc/sp01/**'],
          reason: 'isolated feasibility program',
        }),
      ],
    })
    const report = auditRepositoryScope({
      manifest,
      files: [
        'README.md',
        'scripts/coverage/experiments/probe.mjs',
        'scripts/coverage/experiments/fixtures/input.json',
        'scripts/poc/sp01/poc.mjs',
      ],
      verifyDomains: false,
    })
    expect(report.problems).toEqual([])
    expect(report.counts.excludedFiles).toBe(3)
    const programs = report.categories.find(entry => entry.id === 'coverage-experiment-programs')
    expect(programs?.files.map(entry => entry.file)).toEqual(['scripts/coverage/experiments/probe.mjs'])
    expect(programs?.reason).toBe('verification/scenario program')
    expect(report.categories.find(entry => entry.id === 'coverage-experiment-fixtures')?.fileCount).toBe(1)
    expect(report.categories.find(entry => entry.id === 'sp01-poc')?.fileCount).toBe(1)
  })

  it('fails on a stale pattern but tolerates a planned pattern that has no file yet', () => {
    const planned = auditManifest({
      categories: [category('engineering-source', 'executable', ['scripts/missing/*.mjs'], { plannedPatterns: ['scripts/missing/*.mjs'] }), dataCategory],
    })
    const plannedReport = auditRepositoryScope({ manifest: planned, files: ['README.md'], verifyDomains: false })
    expect(plannedReport.problems).toEqual([])
    expect(plannedReport.counts.pendingPlannedPatterns).toBe(1)

    const stale = auditManifest({
      categories: [category('engineering-source', 'executable', ['scripts/missing/*.mjs']), dataCategory],
    })
    const staleReport = auditRepositoryScope({ manifest: stale, files: ['README.md'], verifyDomains: false })
    expect(staleReport.problems).toEqual([{ kind: 'stale-pattern', category: 'engineering-source', pattern: 'scripts/missing/*.mjs' }])
  })

  it('rejects an unknown category kind instead of silently inventing one', () => {
    const manifest = auditManifest({
      categories: [category('odd', 'both', ['**']), dataCategory],
    })
    ;(manifest.wholeRepositoryAudit as { categories: AuditEntry[] }).categories[0] = category('odd', 'executable' as never, ['**'])
    ;((manifest.wholeRepositoryAudit as { categories: AuditEntry[] }).categories[0] as { kind: string }).kind = 'bogus'
    expect(() => auditRepositoryScope({ manifest, files: ['README.md'], verifyDomains: false })).toThrow('invalid audit category kind')
  })
})

describe('whole-repository audit domain alignment', () => {
  const domains = [{
    id: 'product',
    label: 'Product',
    roots: ['packages/contracts/src'],
    includes: ['packages/*/src/**/*.ts'],
    excludes: [],
  }]

  it('reports a new package production source that the Product domain would omit', () => {
    const manifest = auditManifest({
      categories: [category('product-source', 'executable', ['packages/*/src/**/*.ts'], {
        statisticalDomain: { domain: 'product', role: 'included' },
      }), dataCategory],
      domains,
    })
    const tree = scratch('audit-domain-gap-')
    const report = auditRepositoryScope({
      manifest,
      repoRoot: tree,
      files: ['README.md', 'packages/newpkg/src/x.ts'],
    })
    expect(report.counts.byCategory['product-source']).toBe(1)
    expect(report.problems).toContainEqual({
      kind: 'domain-gap',
      direction: 'not-in-domain',
      category: 'product-source',
      domain: 'product',
      role: 'included',
      file: 'packages/newpkg/src/x.ts',
    })
  })

  it('passes when product source and the declared Product domain agree', () => {
    const manifest = auditManifest({
      categories: [category('product-source', 'executable', ['packages/*/src/**/*.ts'], {
        statisticalDomain: { domain: 'product', role: 'included' },
      }), dataCategory],
      domains,
    })
    const tree = scratch('audit-domain-ok-')
    write(tree, 'packages/contracts/src/a.ts', 'export const a = 1\n')
    const report = auditRepositoryScope({ manifest, repoRoot: tree, files: ['README.md', 'packages/contracts/src/a.ts'] })
    expect(report.problems).toEqual([])
  })
})

describe('planned declared-domain entries', () => {
  const manifest = {
    domains: [{ id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts', 'src/planned/*.ts'], excludes: [] }],
    plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/planned/*.ts', reason: 'planned file' }],
    outOfLanguageScope: [],
    nonSourceContent: [],
  }

  it('does not report a stale include for a planned declaration', () => {
    const tree = scratch('planned-include-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    expect(resolveScope({ manifest, repoRoot: tree }).problems).toEqual([])
  })

  it('reports a planned declaration that no declared pattern refers to', () => {
    const tree = scratch('planned-stale-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    const report = resolveScope({
      manifest: { ...manifest, plannedScopeDeclarations: [{ kind: 'include', domain: 'product', pattern: 'src/gone/*.ts', reason: 'stale' }] },
      repoRoot: tree,
    })
    expect(report.problems).toContainEqual({ kind: 'stale-planned-declaration', declarationKind: 'include', pattern: 'src/gone/*.ts' })
  })
})

describe('repository file listing', () => {
  it('reads Git-tracked files plus untracked files that Git does not ignore', () => {
    const tree = scratch('audit-git-')
    execFileSync('git', ['init', '--quiet', tree])
    write(tree, '.gitignore', '*.log\ncoverage/\nnode_modules/\n')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'spare.mjs', 'export {}\n')
    write(tree, 'node_modules/dep/index.mjs', 'export {}\n')
    write(tree, 'coverage/out.json', '{}\n')
    write(tree, 'debug.log', 'noise\n')
    execFileSync('git', ['-C', tree, 'add', '.gitignore', 'src/a.ts'])
    expect(listRepositoryFiles({ repoRoot: tree })).toEqual(['.gitignore', 'spare.mjs', 'src/a.ts'])
  })

  it('omits tracked files deleted from the current working tree', () => {
    const tree = scratch('audit-deleted-')
    execFileSync('git', ['init', '--quiet', tree])
    write(tree, 'kept.ts', 'export const kept = true\n')
    write(tree, 'removed.ts', 'export const removed = true\n')
    execFileSync('git', ['-C', tree, 'add', 'kept.ts', 'removed.ts'])
    rmSync(join(tree, 'removed.ts'))
    expect(listRepositoryFiles({ repoRoot: tree })).toEqual(['kept.ts'])
  })

  it('fails loudly when the root is not a Git worktree', () => {
    const tree = scratch('audit-nogit-')
    expect(() => listRepositoryFiles({ repoRoot: tree })).toThrow('whole-repository audit requires a Git worktree')
  })
})

describe('comment-aware ignore directive scanning', () => {
  it('does not report a directive that only appears inside a string literal', () => {
    const text = "const single = 'v8 ignore next'\nconst doc = '/* v8 ignore next */'\nconst double = \"istanbul ignore next\"\n"
    expect(scanIgnoreDirectivesInText(text, { file: 'a.ts' })).toEqual({ unapproved: [], observedApproved: [] })
  })

  it('does not report a directive inside a template, regular expression or JSX text literal', () => {
    const script = 'const template = `/* c8 ignore start */`\nconst pattern = /v8 ignore next/\n'
    expect(scanIgnoreDirectivesInText(script, { file: 'a.ts' }).unapproved).toEqual([])
    const jsx = 'export const View = () => <p>v8 ignore next</p>\n'
    expect(scanIgnoreDirectivesInText(jsx, { file: 'view.tsx' }).unapproved).toEqual([])
  })

  it('reports real line and block directives including start and stop forms', () => {
    const text = [
      '/* v8 ignore next */',
      'const a = 1',
      '// istanbul ignore if',
      'const b = 2',
      '/* c8 ignore start */',
      'const c = 3',
      '/* c8 ignore stop */',
      '',
    ].join('\n')
    const scan = scanIgnoreDirectivesInText(text, { file: 'a.ts' })
    expect(scan.unapproved.map(entry => [entry.line, entry.directive])).toEqual([
      [1, 'v8 ignore'],
      [3, 'istanbul ignore'],
      [5, 'c8 ignore'],
      [7, 'c8 ignore'],
    ])
  })

  it('does not report prose that mentions the phrases away from the start of a comment line', () => {
    const text = [
      '// We never use v8 ignore directives in this repository.',
      '/*',
      ' * Do not add c8 ignore here, and never istanbul ignore a branch.',
      ' */',
      '',
    ].join('\n')
    expect(scanIgnoreDirectivesInText(text, { file: 'a.ts' }).unapproved).toEqual([])
  })

  it('keeps scanning after a regular expression that contains quote characters', () => {
    const text = "const pattern = /['\"]/u\n// v8 ignore next\nconst a = 1\n"
    const scan = scanIgnoreDirectivesInText(text, { file: 'a.ts' })
    expect(scan.unapproved.map(entry => [entry.line, entry.directive])).toEqual([[2, 'v8 ignore']])
  })

  it('reports an approved directive as an observed approved hit instead of a finding', () => {
    const text = '/* v8 ignore next */\nconst a = 1\n// istanbul ignore if\nconst b = 2\n'
    const scan = scanIgnoreDirectivesInText(text, {
      file: 'a.ts',
      approved: [{ file: 'a.ts', directive: 'v8 ignore' }],
    })
    expect(scan.unapproved.map(entry => entry.directive)).toEqual(['istanbul ignore'])
    expect(scan.observedApproved.map(entry => [entry.line, entry.directive])).toEqual([[1, 'v8 ignore']])
  })

  it('scans files through the manifest policy', () => {
    const tree = scratch('ignore-files-')
    write(tree, 'approved.ts', '/* v8 ignore next */\nconst a = 1\n')
    write(tree, 'unapproved.ts', '// istanbul ignore next\nconst b = 1\n')
    write(tree, 'clean.ts', 'const c = 1\n')
    const manifest = {
      ignoreDirectivePolicy: {
        approved: [{ file: 'approved.ts', directive: 'v8 ignore' }],
        directivePatterns: ['v8 ignore', 'istanbul ignore'],
      },
    }
    const scan = scanIgnoreDirectives(['approved.ts', 'unapproved.ts', 'clean.ts'], manifest, tree)
    expect(scan.observedApproved.map(entry => entry.file)).toEqual(['approved.ts'])
    expect(scan.unapproved.map(entry => [entry.file, entry.line])).toEqual([['unapproved.ts', 1]])
  })
})

describe('real scope manifest', () => {
  it('classifies every planned new path even before the file exists', () => {
    const manifest = loadManifest()
    const planned = [
      'README.md',
      'scripts/coverage/run.mjs',
      'scripts/coverage/run-manifest.mjs',
      'scripts/coverage/coverage-objects.mjs',
      'scripts/coverage/source-diff.mjs',
      'scripts/coverage/baseline.mjs',
      'scripts/coverage/diff-coverage.mjs',
      'scripts/coverage/layers/contract.mjs',
      'scripts/coverage/experiments/probe.mjs',
      'scripts/coverage/experiments/fixtures/input.json',
      'scripts/poc/sp01/poc.mjs',
      'tests/engineering/coverage-scope.spec.ts',
      'vitest.config.ts',
      'vitest.bench.config.ts',
    ]
    const report = auditRepositoryScope({ manifest, files: planned, verifyDomains: false })
    const categoryOf = (file: string) => report.categories.find(entry => entry.files.some(item => item.file === file))?.id
    for (const file of [
      'scripts/coverage/run.mjs',
      'scripts/coverage/run-manifest.mjs',
      'scripts/coverage/coverage-objects.mjs',
      'scripts/coverage/source-diff.mjs',
      'scripts/coverage/baseline.mjs',
      'scripts/coverage/diff-coverage.mjs',
      'scripts/coverage/layers/contract.mjs',
    ]) {
      expect([file, categoryOf(file)]).toEqual([file, 'engineering-source'])
    }
    expect(categoryOf('scripts/coverage/experiments/probe.mjs')).toBe('coverage-experiment-programs')
    expect(categoryOf('scripts/coverage/experiments/fixtures/input.json')).toBe('coverage-experiment-fixtures')
    expect(categoryOf('scripts/poc/sp01/poc.mjs')).toBe('sp01-poc')
    expect(categoryOf('tests/engineering/coverage-scope.spec.ts')).toBe('tests')
    expect(categoryOf('vitest.config.ts')).toBe('build-test-configuration')
    expect(categoryOf('vitest.bench.config.ts')).toBe('build-test-configuration')
    expect(categoryOf('README.md')).toBe('non-executable-data')
  })

  it('classifies the current worktree with no audit problems and preserves the Product range', () => {
    const manifest = loadManifest()
    const report = auditRepositoryScope({ manifest, files: listRepositoryFiles() })
    expect(report.problems).toEqual([])
    expect(report.counts.unclassifiedFiles).toBe(0)
    expect(report.counts.byCategory['product-source']).toBe(100)
    expect(report.counts.byCategory['engineering-source']).toBeGreaterThanOrEqual(56)
    expect(report.counts.byCategory['scenario-drivers']).toBeGreaterThanOrEqual(28)
    expect(report.counts.byCategory['other-language-engineering']).toBeGreaterThanOrEqual(3)
    expect(report.counts.byCategory['test-fixtures']).toBeGreaterThanOrEqual(9)
  })

  it('keeps the resolved domain scope clean and approved ignores at zero', () => {
    const manifest = loadManifest()
    const scope = resolveScope({ manifest })
    expect(scope.problems).toEqual([])
    expect(scope.domains.find(domain => domain.id === 'product')?.included).toHaveLength(100)
    expect(scope.domains.find(domain => domain.id === 'engineering')?.included.length).toBeGreaterThanOrEqual(56)
    expect(manifest.ignoreDirectivePolicy.approved).toEqual([])
    expect(scope.outOfLanguage.map(entry => entry.file)).toEqual(expect.arrayContaining([
      'scripts/e2e/darwin-process-argv.py',
      'scripts/m4/gates.sh',
      'scripts/m4/regressions.sh',
    ]))
  })
})

describe('audit report rendering', () => {
  it('renders the audit and the declared-domain scope problems', () => {
    const manifest = auditManifest({ categories: [dataCategory] })
    const report = auditRepositoryScope({ manifest, files: ['README.md'], verifyDomains: false })
    const text = renderAuditReport(report, [{ kind: 'example' }]).join('\n')
    expect(text).toContain('whole-repository executable-file audit')
    expect(text).toContain('domain scope problems: 1')
    expect(text).toContain('audit problems: 0')
    expect(text).toContain('non-executable-data: 1 files')
  })
})

describe('declared-root scope repository view', () => {
  const domainManifest = {
    domains: [
      { id: 'product', label: 'Product', roots: ['src'], includes: ['src/**/*.ts'] },
      { id: 'engineering', label: 'Engineering', roots: ['scripts'], includes: ['scripts/**/*.mjs'] },
    ],
    nonSourceContent: [],
  }

  function git(tree: string, args: string[]): string {
    return execFileSync('git', args, { cwd: tree, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  }

  function initGitTree(): string {
    const tree = scratch('scope-git-')
    git(tree, ['init', '-q', '-b', 'main'])
    git(tree, ['config', 'user.email', 'scope@example.com'])
    git(tree, ['config', 'user.name', 'Scope Test'])
    return tree
  }

  it('ignores local ignored artefacts so a dirty checkout classifies exactly like a clean one', () => {
    const tree = initGitTree()
    write(tree, '.gitignore', 'coverage/\n*.log\n')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'scripts/run.mjs', 'export const run = 1\n')
    write(tree, 'scripts/evidence/gates.log', 'local only\n')
    const dirty = resolveScope({ manifest: domainManifest as never, repoRoot: tree })
    expect(dirty.problems).toEqual([])
    const engineeringFiles = dirty.domains.find(domain => domain.id === 'engineering')?.included ?? []
    expect(engineeringFiles).toEqual(['scripts/run.mjs'])
    rmSync(join(tree, 'scripts/evidence'), { recursive: true, force: true })
    const clean = resolveScope({ manifest: domainManifest as never, repoRoot: tree })
    expect(clean.problems).toEqual([])
    expect(clean.domains.map(domain => domain.included)).toEqual(dirty.domains.map(domain => domain.included))
  })

  it('propagates a real Git failure instead of silently degrading to a directory walk', () => {
    const tree = scratch('scope-broken-git-')
    mkdirSync(join(tree, '.git'), { recursive: true })
    write(tree, 'src/a.ts', 'export const a = 1\n')
    expect(() => resolveScope({ manifest: domainManifest as never, repoRoot: tree })).toThrow()
  })

  it('still walks a plain non-Git fixture tree directly', () => {
    const tree = scratch('scope-plain-')
    write(tree, 'src/a.ts', 'export const a = 1\n')
    write(tree, 'scripts/run.mjs', 'export const run = 1\n')
    const scope = resolveScope({ manifest: domainManifest as never, repoRoot: tree })
    expect(scope.problems).toEqual([])
    expect(scope.domains.find(domain => domain.id === 'product')?.included).toEqual(['src/a.ts'])
  })
})
