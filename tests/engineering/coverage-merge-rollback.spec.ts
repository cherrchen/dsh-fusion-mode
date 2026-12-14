import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** When armed, the mocked filesystem fails at the selected atomic-publication step. */
const control = vi.hoisted(() => ({ failStagingRename: false, failStagingRemove: false, failBackupRestore: false }))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      const source = String(from)
      if (control.failStagingRename && source.includes('.staging-')) throw Object.assign(new Error('synthetic staging rename failure'), { code: 'EIO' })
      if (control.failBackupRestore && source.includes('.backup-')) throw Object.assign(new Error('synthetic backup restore failure'), { code: 'EIO' })
      return actual.renameSync(from, to)
    },
    rmSync: (path: string, options?: { recursive?: boolean, force?: boolean }) => {
      if (control.failStagingRemove && String(path).includes('.staging-')) throw Object.assign(new Error('synthetic staging remove failure'), { code: 'EIO' })
      return actual.rmSync(path, options)
    },
  }
})

const { publishMergedReport } = await import('../../scripts/coverage/merge.mjs')

const temporary: string[] = []

afterEach(() => {
  control.failStagingRename = false
  control.failStagingRemove = false
  control.failBackupRestore = false
  while (temporary.length > 0) rmSync(temporary.pop()!, { recursive: true, force: true })
})

/** A minimal merge result accepted by the publication step. */
function merged() {
  return {
    coverage: { 'src/a.ts': { statementMap: {}, s: {}, fnMap: {}, f: {}, branchMap: {}, b: {} } },
    identity: { sourceFingerprint: 'f' }, inputs: [], layers: [], duplicates: [], scope: {}, totals: {}, warnings: [], errors: [],
  }
}

describe('atomic merge publication rollback', () => {
  it('restores the previous publication when the staging rename fails', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'merge-rollback-')))
    temporary.push(root)
    const output = join(root, 'merged')
    mkdirSync(output)
    writeFileSync(join(output, 'previous.json'), '{"previous":true}\n')
    control.failStagingRename = true
    expect(() => publishMergedReport({ merged: merged(), outputDir: output })).toThrow(/synthetic staging rename failure/)
    expect(readFileSync(join(output, 'previous.json'), 'utf8')).toContain('previous')
    expect(readdirSync(root).filter(name => name.includes('.staging-') || name.includes('.backup-'))).toEqual([])
  })

  it('keeps the original error when staging cleanup also fails', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'merge-rollback-cleanup-')))
    temporary.push(root)
    const output = join(root, 'merged')
    control.failStagingRename = true
    control.failStagingRemove = true
    expect(() => publishMergedReport({ merged: merged(), outputDir: output })).toThrow(/synthetic staging rename failure/)
    expect(readdirSync(root).filter(name => name.includes('.staging-')).length).toBeGreaterThan(0)
  })

  it('restores the backup when a staged rename leaves no output behind', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'merge-rollback-backup-')))
    temporary.push(root)
    const output = join(root, 'merged')
    mkdirSync(output)
    writeFileSync(join(output, 'previous.json'), '{"previous":true}\n')
    control.failStagingRename = true
    expect(() => publishMergedReport({ merged: merged(), outputDir: output })).toThrow(/synthetic staging rename failure/)
    expect(readFileSync(join(output, 'previous.json'), 'utf8')).toContain('previous')
  })
})
