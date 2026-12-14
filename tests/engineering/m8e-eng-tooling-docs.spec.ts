import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VirtualFileSystem, virtualFsModule } from './m8e-eng-tooling-virtual-fs'

/**
 * The documentation gate anchors every path at the repository root, so these
 * cases serve an explicit virtual repository instead of the checkout. The
 * checker still walks its real directory tree, reads its real files, applies
 * its real regexes and prints its real verdict; the fixtures below decide what
 * exists, so every rule — and every failure it must report — is exercised.
 */

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

function zhHeader(englishName: string, title = '文档'): string {
  return `<div align="center">\n\n# ${title}\n\n中文 | [English](./${englishName})\n\n</div>\n\n`
}

function enHeader(chineseName: string, title = 'Document'): string {
  return `<div align="center">\n\n# ${title}\n\n[中文](./${chineseName}) | English\n\n</div>\n\n`
}

function cleanTree(): VirtualFileSystem {
  const tree = new VirtualFileSystem(REPO_ROOT)
  tree.addFile('README.md', zhHeader('README.en.md', '项目') + '[target](./docs/reference/target.md)\n')
  tree.addFile('README.en.md', enHeader('README.md', 'Project') + '[target](./docs/reference/target.md)\n')
  tree.addFile('CHANGELOG.md', zhHeader('CHANGELOG.en.md', '变更') + 'notes\n')
  tree.addFile('CHANGELOG.en.md', enHeader('CHANGELOG.md', 'Changelog') + 'notes\n')
  tree.addFile('.agent/note/topic.md', zhHeader('topic.en.md', '知识') + 'note\n')
  tree.addFile('.agent/note/topic.en.md', enHeader('topic.md', 'Knowledge') + 'note\n')
  for (const directory of ['requirements', 'architecture', 'decisions', 'plans', 'development', 'guide', 'reference', 'troubleshooting']) {
    tree.addDirectory('docs/' + directory)
  }
  tree.addFile('docs/roadmap/README.md', zhHeader('README.en.md', '路线图') + '## 进度总账\n')
  tree.addFile('docs/roadmap/README.en.md', enHeader('README.md', 'Roadmap') + '## Progress Ledger\n')
  tree.addFile('docs/decisions/ADR-0001-valid-decision.md', 'decision\n')
  tree.addFile('docs/plans/active/plan.md', 'active plan\n')
  tree.addFile('docs/plans/completed/old.md', 'completed plan\n')
  tree.addFile('docs/reference/target.md', 'target\n')
  tree.addFile('notes.txt', 'not markdown\n')
  for (const ignored of ['.git', 'node_modules', 'coverage', 'evidence', 'dist']) {
    tree.addFile(ignored + '/ignored.md', '# ignored\n')
  }
  return tree
}

interface RunResult {
  logs: string[]
  errors: string[]
  exitCode: typeof process.exitCode
}

async function runChecker(tree: VirtualFileSystem): Promise<RunResult> {
  const logs: string[] = []
  const errors: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  process.exitCode = undefined
  vi.doMock('node:fs', async () => await virtualFsModule(tree))
  vi.resetModules()
  try {
    await import('../../scripts/check-docs.mjs?case=' + String(Math.random()))
  } finally {
    vi.doUnmock('node:fs')
    vi.resetModules()
  }
  return { logs, errors, exitCode: process.exitCode }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('node:fs')
  vi.resetModules()
  process.exitCode = undefined
})

async function loadCheckerExports() {
  const tree = new VirtualFileSystem(REPO_ROOT)
  vi.doMock('node:fs', async () => await virtualFsModule(tree))
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const saved = process.exitCode
  process.exitCode = undefined
  vi.resetModules()
  const module = await import('../../scripts/check-docs.mjs?exports=' + String(Math.random()))
  process.exitCode = saved
  vi.doUnmock('node:fs')
  vi.resetModules()
  return module
}

describe('documentation gate', () => {
  it('passes a repository that satisfies every structural rule', async () => {
    const { logs, exitCode } = await runChecker(cleanTree())
    const output = logs.join('\n')
    expect(output.match(/\[PASS\]/gu)).toHaveLength(12)
    expect(output).not.toContain('[FAIL]')
    expect(output).toContain('\n0 errors, 0 warnings.')
    expect(output).toContain('\nDocumentation checks passed.')
    expect(exitCode).toBeUndefined()
  })

  it('reports the singular error form for exactly one violation', async () => {
    const tree = cleanTree()
    tree.addFile('docs/reference/empty.md', '   \n')
    const { logs, exitCode } = await runChecker(tree)
    const output = logs.join('\n')
    expect(output).toContain('[FAIL] Empty documents')
    expect(output).toContain('\n1 error, 0 warnings.')
    expect(output).toContain('\nDocumentation checks failed.')
    expect(exitCode).toBe(1)
  })

  it('reports every independent violation with its file and line', async () => {
    const tree = new VirtualFileSystem(REPO_ROOT)
    // README pairing in both directions, plus a file directly under docs/.
    tree.addFile('README.md', zhHeader('README.en.md', '项目'))
      .addFile('docs/guide/README.en.md', enHeader('README.md', 'Guide'))
      .addFile('docs/README.md', zhHeader('README.en.md', 'Docs'))
      .addFile('docs/README.en.md', enHeader('README.md', 'Docs'))
    // Agent-note pairing and scratchpad naming.
    tree.addFile('.agent/note/temp.md', zhHeader('temp.en.md', '临时'))
    tree.addFile('.agent/note/orphan.en.md', enHeader('orphan.md', 'Orphan'))
    // Wrong English suffix form.
    tree.addFile('docs/guide/wrong_en.md', 'wrong\n')
    // CHANGELOG pairs in both directions, with a lone English copy.
    tree.addFile('CHANGELOG.md', zhHeader('CHANGELOG.en.md', '变更'))
    tree.addFile('docs/reference/CHANGELOG.en.md', enHeader('CHANGELOG.md', 'Changelog'))
    // A bilingual pair whose headers are missing, and one whose link is wrong.
    tree.addFile('docs/reference/pair.md', '# no header\n')
    tree.addFile('docs/reference/pair.en.md', '# no header\n')
    tree.addFile('docs/reference/mismatch.md', zhHeader('other.en.md', 'Mismatch'))
    tree.addFile('docs/reference/mismatch.en.md', enHeader('other.md', 'Mismatch'))
    tree.addFile('docs/reference/other.en.md', enHeader('mismatch.md', 'Other'))
    tree.addFile('docs/reference/other.md', zhHeader('mismatch.en.md', 'Other'))
    // Broken, angle-bracketed, unclosed, decoded and code-fenced links.
    tree.addFile('docs/reference/target.md', 'target\n')
    tree.addFile('docs/reference/links.md', [
      '[gone](./gone.md)',
      '[angle](<./target.md>)',
      '[unclosed](<./target.md)',
      '[empty](<>)',
      '[decoded](./ta%72get.md)',
      '[invalid-encoding](%E0%A4%A)',
      '[anchor](#section)',
      '[web](https://example.invalid/x)',
      '[mail](mailto:team@example.invalid)',
      '```md',
      '[fenced](./missing-in-fence.md)',
      '/Users/inside-fence/file',
      '```',
      '~~~',
      '[tilde](./missing-in-tilde.md)',
      '~~~',
      'before [inline](./gone-inline.md) after',
    ].join('\n'))
    // Absolute paths of each shape.
    tree.addFile('docs/reference/absolute.md', [
      '/Users/alice/secret',
      'C:\\Users\\bob\\secret',
      'file:///tmp/secret',
    ].join('\n'))
    // Plan lifecycle conflict and a forbidden ledger heading in a plan.
    tree.addFile('docs/plans/active/same.md', 'plan\n')
    tree.addFile('docs/plans/completed/same.md', 'plan\n')
    tree.addFile('docs/plans/active/ledger.md', '## 进度总账\n')
    // ADR naming and duplicate numbering.
    tree.addFile('docs/decisions/notes.md', 'not an adr\n')
    tree.addFile('docs/decisions/ADR-0001-first.md', 'adr\n')
    tree.addFile('docs/decisions/ADR-0001-second.md', 'adr\n')
    // Empty document and an unexpected docs/ subdirectory.
    tree.addFile('docs/reference/empty.md', '\n')
    tree.addFile('docs/extra/note.md', 'extra\n')
    // Roadmap without its required ledger sections.
    tree.addFile('docs/roadmap/README.md', zhHeader('README.en.md', '路线图'))
    tree.addFile('docs/roadmap/README.en.md', enHeader('README.md', 'Roadmap'))

    const { logs, exitCode } = await runChecker(tree)
    const output = logs.join('\n')
    expect(output).toContain('[FAIL] README bilingual pairs')
    expect(output).toContain('Missing counterpart: README.en.md')
    expect(output).toContain('Missing counterpart: README.md')
    expect(output).toContain('[FAIL] Agent note bilingual pairs')
    expect(output).toContain('Missing counterpart: temp.en.md')
    expect(output).toContain('Missing counterpart: orphan.md')
    expect(output).toContain('[FAIL] English document suffixes')
    expect(output).toContain('Wrong English-suffix form, use ".en.md": wrong_en.md')
    expect(output).toContain('[FAIL] Bilingual pairs and headers')
    expect(output).toContain('Missing Chinese counterpart: CHANGELOG.md')
    expect(output).toContain('Missing counterpart: CHANGELOG.en.md')
    expect(output).toContain('Expected centered bilingual header with "中文 | [English](./pair.en.md)" at top of file')
    expect(output).toContain('Expected centered bilingual header with "[中文](./pair.md) | English" at top of file')
    expect(output).toContain('Header language link points to "./other.en.md", expected "./mismatch.en.md"')
    expect(output).toContain('Header language link points to "./other.md", expected "./mismatch.md"')
    expect(output).toContain('Missing Chinese counterpart: README.md')
    expect(output).toContain('[FAIL] Markdown local links')
    expect(output).toContain('Broken link: ./gone.md')
    expect(output).toContain('Broken link: <./target.md')
    expect(output).toContain('Broken link: %E0%A4%A')
    expect(output).toContain('Broken link: ./gone-inline.md')
    expect(output).not.toContain('missing-in-fence')
    expect(output).not.toContain('missing-in-tilde')
    expect(output).toContain('[FAIL] Absolute paths')
    expect(output).toContain('Accidental Unix home absolute path: /Users/alice/secret')
    expect(output).toContain('Accidental Windows user absolute path: C:\\Users\\bob\\secret')
    expect(output).toContain('Accidental file:// URL: file:///tmp/secret')
    expect(output).not.toContain('inside-fence')
    expect(output).toContain('[FAIL] Agent note filenames')
    expect(output).toContain('Scratchpad-style filename in .agent/note/')
    expect(output).toContain('[FAIL] Plan lifecycle')
    expect(output).toContain('Same plan exists in both active/ and completed/: same.md')
    expect(output).toContain('[FAIL] ADR naming')
    expect(output).toContain('Invalid ADR filename, expected "ADR-NNNN-short-title.md": notes.md')
    expect(output).toContain('Duplicate ADR number 0001: ADR-0001-second.md and ADR-0001-first.md')
    expect(output).toContain('[FAIL] Empty documents')
    expect(output).toContain('Empty markdown document')
    expect(output).toContain('[FAIL] docs/ directory structure')
    expect(output).toContain('Unexpected docs/ subdirectory: extra')
    expect(output).toContain('Missing expected docs/ subdirectory: requirements')
    expect(output).toContain('[FAIL] Roadmap and Plan boundaries')
    expect(output).toContain('docs/roadmap/README.md must contain a "## 进度总账" section')
    expect(output).toContain('docs/roadmap/README.en.md must contain a "## Progress Ledger" section')
    expect(output).toContain('docs/plans/ must not contain a progress ledger heading (## 进度总账)')
    expect(output).toMatch(/\n\d+ errors, 0 warnings\./)
    expect(exitCode).toBe(1)
  })

  it('reports a missing docs/ tree and missing roadmap files', async () => {
    const tree = new VirtualFileSystem(REPO_ROOT)
    tree.addFile('README.md', zhHeader('README.en.md') + 'text\n')
    tree.addFile('README.en.md', enHeader('README.md') + 'text\n')
    const { logs, exitCode } = await runChecker(tree)
    const output = logs.join('\n')
    expect(output).toContain('Missing docs/ directory')
    expect(output).toContain('Missing docs/roadmap/README.md')
    expect(output).toContain('Missing docs/roadmap/README.en.md')
    expect(output).toContain('[PASS] Plan lifecycle')
    expect(exitCode).toBe(1)
  })

  it('reports a lone English CHANGELOG without its Chinese counterpart', async () => {
    const tree = new VirtualFileSystem(REPO_ROOT)
    tree.addFile('CHANGELOG.en.md', enHeader('CHANGELOG.md', 'Changelog'))
    const { logs, exitCode } = await runChecker(tree)
    const output = logs.join('\n')
    expect(output).toContain('Missing counterpart: CHANGELOG.md')
    expect(output).toContain('Missing Chinese counterpart: CHANGELOG.md')
    expect(exitCode).toBe(1)
  })

  it('skips a pair whose keys were already judged and supports an allowlisted absolute-path prefix', async () => {
    const module = await loadCheckerExports()
    const read = (rel: string): string => {
      const contents: Record<string, string> = {
        'x.md': zhHeader('x.en.md', 'X'),
        'x.en.md': enHeader('x.md', 'X'),
        'x.en.en.md': enHeader('x.en.md', 'X EN'),
      }
      const value = contents[rel]
      if (value === undefined) throw new Error('unexpected read ' + rel)
      return value
    }
    const pairs = module.checkBilingualPairsAndHeaders(['x.md', 'x.en.md', 'x.en.en.md', 'x.en.md'], read)
    expect(pairs.issues).toEqual([])
    const absolute = module.checkAbsolutePaths(['docs/exempt.md'], ['docs/'])
    expect(absolute.issues).toEqual([])
  })

  it('reports singular error and warning counts through the injected summary reporter', async () => {
    const module = await loadCheckerExports()
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    const saved = process.exitCode
    process.exitCode = undefined
    try {
      const summary = module.reportSummary([
        { name: 'one error', issues: [{ level: 'error', check: 'one error', message: 'broken' }] },
        { name: 'one warning', issues: [{ level: 'warning', check: 'one warning', message: 'advisory' }] },
      ])
      expect(summary).toEqual({ errors: 1, warnings: 1 })
      expect(logs).toContain('\n1 error, 1 warning.')
      expect(process.exitCode).toBe(1)
    } finally {
      process.exitCode = saved
    }
  })

  it('strips a leading byte-order mark before judging a header', async () => {
    const tree = cleanTree()
    tree.addFile('docs/reference/bom.md', '\uFEFF' + zhHeader('bom.en.md', 'BOM').trimStart())
    tree.addFile('docs/reference/bom.en.md', '\uFEFF' + enHeader('bom.md', 'BOM').trimStart())
    const { logs, exitCode } = await runChecker(tree)
    const output = logs.join('\n')
    expect(output).toContain('[PASS] Bilingual pairs and headers')
    expect(exitCode).toBeUndefined()
  })
})
