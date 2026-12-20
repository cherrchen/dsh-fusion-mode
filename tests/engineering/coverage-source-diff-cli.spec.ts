import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addedLinesByFile, collectSourceChanges, parseNameStatus, parseUnifiedHunks } from '../../scripts/coverage/source-diff.mjs'
import { makeLink } from '../fixtures/link.mjs'

const temporary: string[] = []
afterEach(() => {
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

function repo(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'source-diff-')))
  temporary.push(root)
  execFileSync('git', ['init', '-q'], { cwd: root })
  writeFileSync(join(root, 'base.ts'), 'one\n')
  execFileSync('git', ['add', '.'], { cwd: root })
  execFileSync('git', ['-c', 'user.name=F', '-c', 'user.email=f@example.test', 'commit', '-q', '-m', 'base'], { cwd: root })
  return root
}

describe('source diff parsing', () => {
  it('parses status lines without optional prefixes and skips empty records', () => {
    const files = parseNameStatus(['', 'R100\told.ts\tnew.ts', 'C90\tfrom.ts\tcopy.ts', 'A\tadded.ts', 'D\tgone.ts', 'M\tmod.ts', 'T\ttype.ts', 'R100\tonly.ts'].join('\n'))
    expect(files.get('new.ts')).toEqual({ status: 'renamed', basePath: 'old.ts' })
    expect(files.get('copy.ts')).toEqual({ status: 'copied', basePath: 'from.ts' })
    expect(files.get('added.ts')).toEqual({ status: 'added', basePath: null })
    expect(files.get('gone.ts')).toEqual({ status: 'deleted', basePath: null })
    expect(files.get('mod.ts')).toEqual({ status: 'modified', basePath: null })
    expect(files.get('only.ts')).toBeUndefined()
  })

  it('parses hunks with and without a/ b/ prefixes and /dev/null sides', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '+++ src/a.ts',
      '--- src/a.ts',
      '@@ -1,0 +2,1 @@',
      '+added',
      'diff --git a/gone.ts b/gone.ts',
      '--- a/gone.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-gone',
    ].join('\n')
    const files = parseUnifiedHunks(diff)
    expect(files.get('src/a.ts')).toMatchObject({ basePath: 'src/a.ts' })
    expect(files.get('gone.ts')).toBeUndefined()
    expect(files.get('src/a.ts')?.addedLines.has(2)).toBe(true)
  })

  it('skips an added path that vanished before it can be read', async () => {
    const root = repo()
    writeFileSync(join(root, 'empty.ts'), '')
    execFileSync('git', ['add', 'empty.ts'], { cwd: root })
    vi.resetModules()
    const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
    vi.doMock('node:fs', () => ({
      ...actual,
      existsSync: (path: string) => String(path).endsWith('empty.ts') ? false : actual.existsSync(path),
    }))
    try {
      const fresh = await import('../../scripts/coverage/source-diff.mjs')
      const changes = fresh.collectSourceChanges({ repoRoot: root, base: 'HEAD', includeUntracked: false })
      expect(changes.files.get('empty.ts')).toMatchObject({ status: 'added', addedLines: new Set() })
    } finally {
      vi.doUnmock('node:fs')
      vi.resetModules()
    }
  })

  it('collects staged empty additions, untracked content and dangling links', () => {
    const root = repo()
    writeFileSync(join(root, 'empty.ts'), '')
    execFileSync('git', ['add', 'empty.ts'], { cwd: root })
    writeFileSync(join(root, 'untracked.ts'), 'one\ntwo\n')
    makeLink(join(root, 'missing'), join(root, 'dangling.ts'))
    const changes = collectSourceChanges({ repoRoot: root, base: 'HEAD' })
    expect(changes.files.get('empty.ts')).toMatchObject({ status: 'added', basePath: null })
    expect(changes.files.get('untracked.ts')?.addedLines.size).toBe(2)
    expect(changes.files.has('dangling.ts')).toBe(false)
    const lines = addedLinesByFile({ files: new Map([
      ['kept.ts', { status: 'modified', addedLines: new Set([3]) }],
      ['quiet.ts', { status: 'modified', addedLines: new Set() }],
      ['gone.ts', { status: 'deleted', addedLines: new Set([1]) }],
    ]) })
    expect([...lines.keys()]).toEqual(['kept.ts'])
  })
})
