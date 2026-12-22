/**
 * Branch-exact tests of the workflow supply-chain policy checker. The rules
 * are exercised as pure functions against crafted sources; the directory
 * scan runs against fabricated trees and — exactly once — against the real
 * repository workflows, which must themselves satisfy the policy.
 */
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  parseUsesLine,
  usesEntries,
  pinViolations,
  permissionViolations,
  triggerViolations,
  localReferenceViolations,
  analyzeWorkflow,
  analyzeWorkflowDirectory,
  main,
} from '../../scripts/check-workflow-security.mjs'

const temporaryDirectories: string[] = []

function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), 'm8f-wfsec-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.restoreAllMocks()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

const SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1'

describe('parseUsesLine', () => {
  it('returns null for lines without a uses statement', () => {
    expect(parseUsesLine('      - run: pnpm install')).toBeNull()
    expect(parseUsesLine('')).toBeNull()
  })

  it('classifies local reusable workflow references', () => {
    const parsed = parseUsesLine('    uses: ./.github/workflows/ci.yml')
    expect(parsed).toEqual({ kind: 'local', reference: './.github/workflows/ci.yml', comment: undefined })
  })

  it('classifies references without any ref as unpinned', () => {
    const parsed = parseUsesLine('      - uses: actions/checkout')
    expect(parsed?.kind).toBe('unpinned')
  })

  it('classifies external references with path, ref and comment', () => {
    const parsed = parseUsesLine(`      - uses: actions/checkout@${SHA} # v7.0.1`)
    expect(parsed).toMatchObject({ kind: 'external', path: 'actions/checkout', ref: SHA, comment: 'v7.0.1' })
  })

  it('splits at the last at-sign so docker-style paths keep theirs', () => {
    const parsed = parseUsesLine('      - uses: docker://image@sha256:abc')
    expect(parsed?.ref).toBe('sha256:abc')
  })
})

describe('usesEntries', () => {
  it('collects every uses statement with one-based line numbers', () => {
    const source = `steps:\n  - uses: actions/checkout@${SHA} # v7.0.1\n  - run: x\n  - uses: actions/setup-node@v4`
    const entries = usesEntries(source)
    expect(entries).toHaveLength(2)
    expect(entries[0].line).toBe(2)
    expect(entries[1].line).toBe(4)
  })
})

describe('pinViolations', () => {
  it('accepts a full-SHA pin carrying the version comment', () => {
    const entry = { kind: 'external', reference: `actions/checkout@${SHA}`, ref: SHA, comment: 'v7.0.1', line: 3 }
    expect(pinViolations(entry as never, 'w.yml')).toEqual([])
  })

  it('fails an unpinned reference', () => {
    const entry = { kind: 'unpinned', reference: 'actions/checkout', line: 3 }
    expect(pinViolations(entry as never, 'w.yml')[0]).toContain('carries no @ref')
  })

  it('passes local references through untouched', () => {
    const entry = { kind: 'local', reference: './x.yml', line: 3 }
    expect(pinViolations(entry as never, 'w.yml')).toEqual([])
  })

  it('fails a mutable major-tag reference before any comment check', () => {
    const entry = { kind: 'external', reference: 'actions/checkout@v4', ref: 'v4', comment: 'v4.2.2', line: 5 }
    const violations = pinViolations(entry as never, 'w.yml')
    expect(violations).toHaveLength(1)
    expect(violations[0]).toContain('mutable reference')
    expect(violations[0]).toContain('w.yml:5')
  })

  it('fails a SHA pin without the version comment', () => {
    const entry = { kind: 'external', reference: `actions/checkout@${SHA}`, ref: SHA, comment: undefined, line: 3 }
    expect(pinViolations(entry as never, 'w.yml')[0]).toContain('readability comment')
  })

  it('fails a SHA pin whose comment is not a version', () => {
    const entry = { kind: 'external', reference: `actions/checkout@${SHA}`, ref: SHA, comment: 'pinned', line: 3 }
    expect(pinViolations(entry as never, 'w.yml')[0]).toContain('readability comment')
  })

  it('accepts prerelease-shaped version comments', () => {
    const entry = { kind: 'external', reference: `x/y@${SHA}`, ref: SHA, comment: 'v1.2.3-rc.1', line: 1 }
    expect(pinViolations(entry as never, 'w.yml')).toEqual([])
  })
})

describe('permissionViolations', () => {
  it('fails a missing top-level permissions block', () => {
    expect(permissionViolations({}, 'w.yml')[0]).toContain('no top-level permissions')
  })

  it('fails write-all', () => {
    expect(permissionViolations({ permissions: 'write-all' }, 'w.yml')[0]).toContain('write-all')
  })

  it('accepts the read-all and none shorthand shapes', () => {
    expect(permissionViolations({ permissions: 'read-all' }, 'w.yml')).toEqual([])
    expect(permissionViolations({ permissions: 'none' }, 'w.yml')).toEqual([])
  })

  it('fails an unreadable permissions shape', () => {
    expect(permissionViolations({ permissions: 42 }, 'w.yml')[0]).toContain('unreadable shape')
    expect(permissionViolations({ permissions: null }, 'w.yml')[0]).toContain('unreadable shape')
  })

  it('fails any write grant at the top level', () => {
    expect(permissionViolations({ permissions: { contents: 'write' } }, 'w.yml')[0]).toContain('contents: write')
    expect(permissionViolations({ permissions: { actions: 'admin' } }, 'w.yml')[0]).toContain('actions: admin')
  })

  it('accepts read-only top-level permissions', () => {
    expect(permissionViolations({ permissions: { contents: 'read' } }, 'w.yml')).toEqual([])
  })
})

describe('triggerViolations', () => {
  it('fails pull_request_target', () => {
    expect(triggerViolations({ on: { pull_request_target: {} } }, 'w.yml')[0]).toContain('pull_request_target')
  })

  it('accepts ordinary triggers and non-object shapes', () => {
    expect(triggerViolations({ on: { push: {} } }, 'w.yml')).toEqual([])
    expect(triggerViolations({ on: 'push' }, 'w.yml')).toEqual([])
    expect(triggerViolations({}, 'w.yml')).toEqual([])
  })
})

describe('localReferenceViolations', () => {
  it('fails a reference that does not resolve inside the repository', () => {
    const entries = [{ kind: 'local', reference: './.github/workflows/missing.yml', line: 2 }]
    expect(localReferenceViolations(entries as never, 'w.yml', '/nonexistent-root')[0]).toContain('does not resolve')
  })

  it('accepts a reference that resolves and skips non-local entries', () => {
    const root = scratch()
    mkdirSync(join(root, 'wf'), { recursive: true })
    writeFileSync(join(root, 'wf', 'ci.yml'), 'on: push\n')
    const entries = [
      { kind: 'local', reference: './wf/ci.yml', line: 2 },
      { kind: 'external', reference: `actions/checkout@${SHA}`, ref: SHA, line: 3 },
    ]
    expect(localReferenceViolations(entries as never, 'w.yml', root)).toEqual([])
  })
})

describe('analyzeWorkflow', () => {
  it('reports yaml parse failure instead of crashing', () => {
    const violations = analyzeWorkflow(':\n  - [unclosed', 'w.yml')
    expect(violations.some(violation => violation.includes('does not parse'))).toBe(true)
  })

  it('aggregates pin, permission and trigger violations of one source', () => {
    const source = [
      'on:',
      '  pull_request_target: {}',
      'jobs:',
      '  x:',
      '    steps:',
      '      - uses: actions/checkout@v4',
    ].join('\n')
    const violations = analyzeWorkflow(source, 'w.yml')
    expect(violations.some(violation => violation.includes('mutable reference'))).toBe(true)
    expect(violations.some(violation => violation.includes('no top-level permissions'))).toBe(true)
    expect(violations.some(violation => violation.includes('pull_request_target'))).toBe(true)
  })
})

describe('analyzeWorkflowDirectory', () => {
  it('scans every yml and yaml file in sorted order', () => {
    const root = scratch()
    const directory = join(root, 'workflows')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'b.yml'), 'on: push\npermissions:\n  contents: read\n')
    writeFileSync(join(directory, 'a.yaml'), 'on: push\npermissions:\n  contents: read\n')
    writeFileSync(join(directory, 'notes.txt'), 'not a workflow')
    expect(analyzeWorkflowDirectory(directory, root)).toEqual([])
  })

  it('collects violations across files', () => {
    const root = scratch()
    const directory = join(root, 'workflows')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'bad.yml'), 'on: push\njobs:\n  x:\n    steps:\n      - uses: actions/checkout@v4\n')
    const violations = analyzeWorkflowDirectory(directory, root)
    expect(violations.some(violation => violation.includes('mutable reference'))).toBe(true)
  })

  it('the real repository workflows satisfy the policy', () => {
    expect(analyzeWorkflowDirectory()).toEqual([])
  })
})

describe('main', () => {
  it('reports violations with exit 1', () => {
    const root = scratch()
    const directory = join(root, 'workflows')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'bad.yml'), 'jobs:\n  x:\n    steps:\n      - uses: actions/checkout@v4\n')
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    expect(main(directory)).toBe(1)
    expect(errors.some(line => line.includes('violation(s)'))).toBe(true)
  })

  it('passes clean trees with exit 0', () => {
    const root = scratch()
    const directory = join(root, 'workflows')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'good.yml'), 'on: push\npermissions:\n  contents: read\n')
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    expect(main(directory)).toBe(0)
    expect(logs.some(line => line.includes('satisfy'))).toBe(true)
  })

  it('uses the repository default directory when none is given', () => {
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    expect(main(undefined)).toBe(0)
    expect(logs.some(line => line.includes('satisfy'))).toBe(true)
  })
})

describe('direct invocation of the CLI entry', () => {
  it('runs the analysis as a command', async () => {
    const script = fileURLToPath(new URL('../../scripts/check-workflow-security.mjs', import.meta.url))
    const savedArgv = process.argv
    const logs: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    process.argv = [process.execPath, script]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/check-workflow-security.mjs?direct=' + String(Math.random()))
    } finally {
      process.argv = savedArgv
    }
    expect(logs.some(line => line.includes('satisfy'))).toBe(true)
  })
})
