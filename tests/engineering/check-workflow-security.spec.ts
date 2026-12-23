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
import { parse as parseYaml } from 'yaml'
import {
  parseUsesLine,
  scanUsesLines,
  usesEntries,
  astUses,
  usesCoverageViolations,
  pinViolations,
  permissionViolations,
  triggerViolations,
  timeoutViolations,
  releaseTopologyViolations,
  localReferenceViolations,
  oidcUsesViolations,
  oidcRunViolations,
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
    expect(parseUsesLine('      # uses: actions/checkout@v4')).toBeNull()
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

  it('decodes double-quoted values and trailing comments', () => {
    const parsed = parseUsesLine(`      - uses: "actions/checkout@${SHA}" # v7.0.1`)
    expect(parsed).toMatchObject({ kind: 'external', reference: `actions/checkout@${SHA}`, comment: 'v7.0.1' })
    const escaped = parseUsesLine('      - uses: "actions/some\\"thing')
    expect(escaped).toBeNull()
  })

  it('decodes single-quoted values with escaped apostrophes', () => {
    const parsed = parseUsesLine(`      - uses: 'actions/checkout@${SHA}' # v7.0.1`)
    expect(parsed).toMatchObject({ kind: 'external', reference: `actions/checkout@${SHA}`, comment: 'v7.0.1' })
  })

  it('keeps multi-token comments whole so the pin rule rejects them', () => {
    const parsed = parseUsesLine(`      - uses: actions/checkout@${SHA} # v7.0.1 pinned`)
    expect(parsed?.comment).toBe('v7.0.1 pinned')
    const twoTokens = parseUsesLine(`      - uses: actions/checkout@${SHA} # v7.0.1 # extra`)
    expect(twoTokens?.comment).toBe('v7.0.1 # extra')
  })

  it('fails closed on malformed uses values', () => {
    expect(parseUsesLine('      - uses:')).toBeNull()
    expect(parseUsesLine('      - uses: "unterminated')).toBeNull()
    expect(parseUsesLine("      - uses: 'unterminated")).toBeNull()
    expect(parseUsesLine('      - uses: "foo" bar')).toBeNull()
    expect(parseUsesLine('      - uses: foo bar')).toBeNull()
    expect(parseUsesLine('      - uses: # only a comment')).toBeNull()
    expect(parseUsesLine('      - uses: ""')).toBeNull()
    expect(parseUsesLine("      - uses: ''")).toBeNull()
  })

  it('splits at the last at-sign so docker-style paths keep theirs', () => {
    const parsed = parseUsesLine('      - uses: docker://image@sha256:abc')
    expect(parsed?.ref).toBe('sha256:abc')
  })
})

describe('scanUsesLines and usesEntries', () => {
  it('collects every parseable uses statement with one-based line numbers', () => {
    const source = `steps:\n  - uses: actions/checkout@${SHA} # v7.0.1\n  - run: x\n  - uses: actions/setup-node@v4`
    const entries = usesEntries(source)
    expect(entries).toHaveLength(2)
    expect(entries[0].line).toBe(2)
    expect(entries[1].line).toBe(4)
  })

  it('records unparseable uses lines separately', () => {
    const scan = scanUsesLines(`steps:\n  - uses: "unterminated\n  - uses: actions/checkout@${SHA} # v7.0.1\n`)
    expect(scan.unparseable).toEqual([2])
    expect(scan.entries).toHaveLength(1)
    expect(scan.entries[0].line).toBe(3)
  })

  it('handles carriage returns', () => {
    const entries = usesEntries(`steps:\r\n  - uses: actions/checkout@${SHA} # v7.0.1\r\n`)
    expect(entries).toHaveLength(1)
    expect(entries[0].comment).toBe('v7.0.1')
  })
})

describe('astUses', () => {
  it('collects job-level and step-level uses strings from the AST', () => {
    expect(astUses(null)).toEqual([])
    expect(astUses({})).toEqual([])
    const references = astUses({
      jobs: {
        caller: { uses: './wf/ci.yml' },
        runner: {
          steps: [null, 'text', { run: 'echo hi' }, { uses: 'a/b@c' }, { uses: 'd/e@f', run: 'x' }],
        },
        scalar: 'not-a-mapping',
        empty: null,
      },
    })
    expect(references).toEqual(['./wf/ci.yml', 'a/b@c', 'd/e@f'])
  })
})

describe('usesCoverageViolations', () => {
  it('fails unparseable raw uses lines with their line numbers', () => {
    const scan = scanUsesLines('steps:\n  - uses: "unterminated\n')
    const violations = usesCoverageViolations([], scan, 'w.yml')
    expect(violations).toHaveLength(1)
    expect(violations[0]).toContain('w.yml:2')
    expect(violations[0]).toContain('cannot be parsed')
  })

  it('pairs every parsed AST use with a raw line', () => {
    const scan = scanUsesLines(`steps:\n  - uses: actions/checkout@${SHA} # v7.0.1\n`)
    expect(usesCoverageViolations([`actions/checkout@${SHA}`], scan, 'w.yml')).toEqual([])
    const mismatch = usesCoverageViolations([`actions/setup-node@${SHA}`], scan, 'w.yml')
    expect(mismatch.some(violation => violation.includes('no matching raw uses line'))).toBe(true)
    expect(mismatch.some(violation => violation.includes('does not correspond'))).toBe(true)
  })

  it('fails raw uses lines with no parsed workflow counterpart', () => {
    const scan = scanUsesLines(`uses: actions/checkout@${SHA} # v7.0.1\n`)
    const violations = usesCoverageViolations([], scan, 'w.yml')
    expect(violations).toHaveLength(1)
    expect(violations[0]).toContain('does not correspond')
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

  it('fails a SHA pin whose comment is not a version or has extra tokens', () => {
    const entry = { kind: 'external', reference: `actions/checkout@${SHA}`, ref: SHA, comment: 'pinned', line: 3 }
    expect(pinViolations(entry as never, 'w.yml')[0]).toContain('readability comment')
    const extra = { kind: 'external', reference: `actions/checkout@${SHA}`, ref: SHA, comment: 'v7.0.1 pinned', line: 3 }
    expect(pinViolations(extra as never, 'w.yml')[0]).toContain('readability comment')
  })

  it('accepts prerelease-shaped version comments', () => {
    const entry = { kind: 'external', reference: `x/y@${SHA}`, ref: SHA, comment: 'v1.2.3-rc.1', line: 1 }
    expect(pinViolations(entry as never, 'w.yml')).toEqual([])
  })
})

describe('permissionViolations', () => {
  it('fails a missing top-level permissions block', () => {
    expect(permissionViolations({}, 'w.yml')[0]).toContain('no top-level permissions')
    expect(permissionViolations(null as never, 'w.yml')[0]).toContain('no top-level permissions')
  })

  it('allows read-all and fails every other scalar', () => {
    expect(permissionViolations({ permissions: 'read-all' }, 'w.yml')).toEqual([])
    expect(permissionViolations({ permissions: 'write-all' }, 'w.yml')[0]).toContain('write-all')
    expect(permissionViolations({ permissions: 'none' }, 'w.yml')[0]).toContain('not allowed')
  })

  it('fails an unreadable permissions shape', () => {
    expect(permissionViolations({ permissions: 42 }, 'w.yml')[0]).toContain('unreadable shape')
    expect(permissionViolations({ permissions: null }, 'w.yml')[0]).toContain('unreadable shape')
    expect(permissionViolations({ permissions: [] }, 'w.yml')[0]).toContain('unreadable shape')
  })

  it('fails any write grant at the top level', () => {
    expect(permissionViolations({ permissions: { contents: 'write' } }, 'w.yml')[0]).toContain('contents: write')
    expect(permissionViolations({ permissions: { actions: 'admin' } }, 'w.yml')[0]).toContain('actions: admin')
  })

  it('accepts read-only top-level permissions', () => {
    expect(permissionViolations({ permissions: { contents: 'read' } }, 'w.yml')).toEqual([])
  })

  it('rejects job-level write grants outside the release publish job', () => {
    const document = {
      permissions: { contents: 'read' },
      jobs: {
        build: { permissions: { contents: 'write' } },
        publish: { permissions: { contents: 'write' } },
        readable: { permissions: { contents: 'read' } },
        readAll: { permissions: 'read-all' },
        writeAll: { permissions: 'write-all' },
        custom: { permissions: 'write' },
        unreadableNumber: { permissions: 42 },
        unreadableNull: { permissions: null },
        unreadableArray: { permissions: [] },
        unspecified: {},
      },
    }
    const violations = permissionViolations(document, 'ci.yml')
    expect(violations.some(violation => violation.includes('job build grants contents: write'))).toBe(true)
    expect(violations.some(violation => violation.includes('job publish grants contents: write'))).toBe(true)
    expect(violations.some(violation => violation.includes('job writeAll permissions is write-all'))).toBe(true)
    expect(violations.some(violation => violation.includes("job custom permissions 'write' is not allowed"))).toBe(true)
    expect(violations.some(violation => violation.includes('job unreadableNumber permissions has an unreadable shape'))).toBe(true)
    expect(violations.some(violation => violation.includes('job unreadableNull permissions has an unreadable shape'))).toBe(true)
    expect(violations.some(violation => violation.includes('job unreadableArray permissions has an unreadable shape'))).toBe(true)
    expect(violations.some(violation => violation.includes('job readable'))).toBe(false)
    expect(violations.some(violation => violation.includes('job readAll'))).toBe(false)
    expect(violations.some(violation => violation.includes('job unspecified'))).toBe(false)
  })

  it('allows only contents+id-token writes on the release publish job', () => {
    const allowed = {
      permissions: { contents: 'read' },
      jobs: { publish: { permissions: { contents: 'write', 'id-token': 'write' } } },
    }
    expect(permissionViolations(allowed, 'release.yml')).toEqual([])
    const extra = {
      permissions: { contents: 'read' },
      jobs: { publish: { permissions: { contents: 'write', 'id-token': 'write', attestations: 'write' } } },
    }
    expect(permissionViolations(extra, 'release.yml')[0]).toContain('attestations: write')
    const nonPublish = {
      permissions: { contents: 'read' },
      jobs: { candidate: { permissions: { contents: 'write' } } },
    }
    expect(permissionViolations(nonPublish, 'release.yml')[0]).toContain('job candidate grants contents: write')
  })

  it('tolerates non-mapping job entries and jobs blocks', () => {
    expect(permissionViolations({ permissions: 'read-all', jobs: null }, 'w.yml')).toEqual([])
    const document = { permissions: 'read-all', jobs: { bad: null, scalar: 'text', good: { permissions: 'read-all' } } }
    expect(permissionViolations(document, 'w.yml')).toEqual([])
  })
})

describe('triggerViolations', () => {
  it('fails pull_request_target in mapping, string and array shapes', () => {
    expect(triggerViolations({ on: { pull_request_target: {} } }, 'w.yml')[0]).toContain('pull_request_target')
    expect(triggerViolations({ on: 'pull_request_target' }, 'w.yml')[0]).toContain('pull_request_target')
    expect(triggerViolations({ on: ['push', 'pull_request_target'] }, 'w.yml')[0]).toContain('pull_request_target')
  })

  it('accepts ordinary triggers and non-object shapes', () => {
    expect(triggerViolations({ on: { push: {} } }, 'w.yml')).toEqual([])
    expect(triggerViolations({ on: 'push' }, 'w.yml')).toEqual([])
    expect(triggerViolations({ on: ['push', 'pull_request'] }, 'w.yml')).toEqual([])
    expect(triggerViolations({ on: 42 }, 'w.yml')).toEqual([])
    expect(triggerViolations({ on: null }, 'w.yml')).toEqual([])
    expect(triggerViolations({}, 'w.yml')).toEqual([])
    expect(triggerViolations(null as never, 'w.yml')).toEqual([])
  })
})

describe('timeoutViolations', () => {
  it('requires positive numeric timeout-minutes on ordinary jobs only', () => {
    expect(timeoutViolations({}, 'w.yml')).toEqual([])
    expect(timeoutViolations(null as never, 'w.yml')).toEqual([])
    expect(timeoutViolations({ jobs: null }, 'w.yml')).toEqual([])
    expect(timeoutViolations({ jobs: [] }, 'w.yml')).toEqual([])
    const violations = timeoutViolations(
      {
        jobs: {
          good: { 'timeout-minutes': 5 },
          missing: {},
          text: { 'timeout-minutes': '5' },
          zero: { 'timeout-minutes': 0 },
          negative: { 'timeout-minutes': -1 },
          malformed: null,
          caller: { uses: './.github/workflows/ci.yml' },
          oddUses: { uses: 42 },
        },
      },
      'w.yml',
    )
    expect(violations).toHaveLength(6)
    expect(violations.some(violation => violation.includes('job good'))).toBe(false)
    expect(violations.some(violation => violation.includes('job caller'))).toBe(false)
    expect(violations.some(violation => violation.includes('job oddUses'))).toBe(true)
    expect(violations.some(violation => violation.includes('job missing'))).toBe(true)
    expect(violations.some(violation => violation.includes('job text'))).toBe(true)
    expect(violations.some(violation => violation.includes('job zero'))).toBe(true)
    expect(violations.some(violation => violation.includes('job negative'))).toBe(true)
    expect(violations.some(violation => violation.includes('job malformed'))).toBe(true)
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

describe('oidcUsesViolations', () => {
  it('accepts allowlisted actions pinned to a full SHA', () => {
    expect(oidcUsesViolations(`actions/checkout@${SHA}`, 'release.yml', 'publish')).toEqual([])
    expect(oidcUsesViolations(`actions/download-artifact@${SHA}`, 'release.yml', 'publish')).toEqual([])
    expect(oidcUsesViolations(`actions/upload-artifact@${SHA}`, 'release.yml', 'publish')).toEqual([])
  })

  it('forbids actions outside the allowlist, including pnpm setup', () => {
    expect(oidcUsesViolations(`pnpm/action-setup@${SHA}`, 'release.yml', 'publish')[0]).toContain('forbidden action')
    expect(oidcUsesViolations(`evil/action@${SHA}`, 'release.yml', 'publish')[0]).toContain('forbidden action')
    expect(oidcUsesViolations('evil/action', 'release.yml', 'publish')[0]).toContain('forbidden action')
  })

  it('requires allowlisted actions to be pinned to a full commit SHA', () => {
    expect(oidcUsesViolations('actions/checkout', 'release.yml', 'publish')[0]).toContain('must be pinned')
    expect(oidcUsesViolations('actions/checkout@v4', 'release.yml', 'publish')[0]).toContain('must be pinned')
  })
})

describe('oidcRunViolations', () => {
  it('allows node scripts/release-publish.mjs and shell comments', () => {
    expect(oidcRunViolations('node scripts/release-publish.mjs --artifacts x', 'release.yml', 'publish')).toEqual([])
    expect(oidcRunViolations('# make pnpm build\nnode scripts/release-publish.mjs', 'release.yml', 'publish')).toEqual([])
    expect(oidcRunViolations('echo ok # pnpm build', 'release.yml', 'publish')).toEqual([])
    expect(oidcRunViolations('echo foo#bar', 'release.yml', 'publish')).toEqual([])
    expect(oidcRunViolations('', 'release.yml', 'publish')).toEqual([])
  })

  it('keeps quoted hash characters out of comment stripping', () => {
    expect(oidcRunViolations('echo "quoted # not comment" && pnpm build', 'release.yml', 'publish')[0]).toContain("forbidden command 'pnpm'")
    expect(oidcRunViolations("echo '# not comment' && npm run build", 'release.yml', 'publish')[0]).toContain("forbidden command 'npm'")
    expect(oidcRunViolations('echo "a \\" # b" && echo ok', 'release.yml', 'publish')).toEqual([])
    expect(oidcRunViolations("echo 'it''s # not comment' && echo ok", 'release.yml', 'publish')).toEqual([])
  })

  it('forbids every build, install, pack and fetch tool as a command', () => {
    const commands = [
      'pnpm run build',
      'pnpm -r build',
      'npm run build',
      'pnpm i',
      'pnpm --dir packages/bundle pack',
      'npx foo',
      'yarn build',
      'bun install',
      'corepack enable',
      'node-gyp rebuild',
      'make',
      'cmake .',
      'tsc -b',
      'vite build',
      'vitest run',
      'tsdown',
      'esbuild x',
      'webpack',
      'rollup -c',
      'python -V',
      'python3 -V',
      'pip install x',
      'pip3 install x',
      'cargo build',
      'go build',
      'mvn package',
      'gradle build',
      'curl https://example.invalid',
      'wget https://example.invalid',
      'echo ok && pnpm build',
      'echo ok; npm pack',
      '$(pnpm build)',
      '/usr/bin/pnpm install',
    ]
    for (const command of commands) {
      const violations = oidcRunViolations(command, 'release.yml', 'publish')
      expect(violations.some(violation => violation.includes('forbidden command'))).toBe(true)
    }
  })

  it('allows only the release publish script as a node invocation', () => {
    expect(oidcRunViolations('node -e "console.log(1)"', 'release.yml', 'publish')[0]).toContain("invokes node with '-e'")
    expect(oidcRunViolations('node scripts/check-pack.mjs', 'release.yml', 'publish')[0]).toContain("invokes node with 'scripts/check-pack.mjs'")
    expect(oidcRunViolations('node', 'release.yml', 'publish')[0]).toContain("'(missing script)'")
    expect(oidcRunViolations('echo node_modules && node "scripts/release-publish.mjs" --x', 'release.yml', 'publish')).toEqual([])
    const multiple = oidcRunViolations('node -e x && node scripts/release-publish.mjs', 'release.yml', 'publish')
    expect(multiple).toHaveLength(1)
  })
})

const compliantRelease = `
on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:
concurrency:
  group: release-publish-\${{ github.ref }}
  cancel-in-progress: false
jobs:
  guard:
    runs-on: ubuntu-24.04
    timeout-minutes: 2
    steps:
      - run: |
          case "$GITHUB_REF" in
            refs/tags/v*) ;;
            *) echo "::error::bad ref"; exit 1 ;;
          esac
  verify:
    needs: guard
    uses: ./.github/workflows/ci.yml
  candidate:
    needs: verify
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - uses: actions/setup-node@${SHA} # v7.2.0
        with:
          cache: ''
  publish:
    needs: candidate
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions:
      contents: write
      id-token: write
    steps:
      - uses: actions/checkout@${SHA} # v7.0.1
      - uses: actions/setup-node@${SHA} # v7.2.0
        with:
          node-version: 24.22.3
      - run: node scripts/release-publish.mjs --artifacts x
`

describe('releaseTopologyViolations', () => {
  it('ignores workflows that are not release.yml', async () => {
    expect(releaseTopologyViolations(await parseYaml('jobs: {}'), 'ci.yml')).toEqual([])
  })

  it('accepts the compliant production topology', async () => {
    expect(releaseTopologyViolations(await parseYaml(compliantRelease), 'release.yml')).toEqual([])
  })

  it('tolerates a null document while still enforcing triggers, concurrency and the guard', () => {
    const violations = releaseTopologyViolations(null as never, 'release.yml')
    expect(violations.some(violation => violation.includes('unreadable on shape'))).toBe(true)
    expect(violations.some(violation => violation.includes('cancel-in-progress'))).toBe(true)
    expect(violations.some(violation => violation.includes('must define a guard job'))).toBe(true)
    expect(violations.some(violation => violation.includes('publish must declare needs: candidate'))).toBe(true)
  })

  it('requires release triggers to be only push tags v* and workflow_dispatch', async () => {
    const extra = await parseYaml(compliantRelease)
    extra.on.pull_request = {}
    expect(releaseTopologyViolations(extra, 'release.yml').some(violation => violation.includes('must not declare the pull_request trigger'))).toBe(true)

    const noDispatch = await parseYaml(compliantRelease)
    delete noDispatch.on.workflow_dispatch
    expect(releaseTopologyViolations(noDispatch, 'release.yml').some(violation => violation.includes('workflow_dispatch'))).toBe(true)

    const noPush = await parseYaml(compliantRelease)
    delete noPush.on.push
    expect(releaseTopologyViolations(noPush, 'release.yml').some(violation => violation.includes('push trigger must define tags'))).toBe(true)

    const branches = await parseYaml(compliantRelease)
    branches.on.push.branches = ['main']
    expect(releaseTopologyViolations(branches, 'release.yml').some(violation => violation.includes('must not declare branches'))).toBe(true)

    const tagsString = await parseYaml(compliantRelease)
    tagsString.on.push.tags = 'v*'
    expect(releaseTopologyViolations(tagsString, 'release.yml').some(violation => violation.includes('must declare exactly tags'))).toBe(true)

    const tagsLength = await parseYaml(compliantRelease)
    tagsLength.on.push.tags = ['v*', 'v1']
    expect(releaseTopologyViolations(tagsLength, 'release.yml').some(violation => violation.includes('must declare exactly tags'))).toBe(true)

    const tagsValue = await parseYaml(compliantRelease)
    tagsValue.on.push.tags = ['main']
    expect(releaseTopologyViolations(tagsValue, 'release.yml').some(violation => violation.includes('must declare exactly tags'))).toBe(true)

    const scalarOn = await parseYaml(compliantRelease)
    scalarOn.on = 'push'
    expect(releaseTopologyViolations(scalarOn, 'release.yml').some(violation => violation.includes('unreadable on shape'))).toBe(true)
  })

  it('fails a concurrency block that permits cancellation mid-publish', async () => {
    const document = await parseYaml(compliantRelease)
    document.concurrency['cancel-in-progress'] = true
    expect(releaseTopologyViolations(document, 'release.yml').some(violation => violation.includes('cancel-in-progress'))).toBe(true)
  })

  it('requires a guard job that checks GITHUB_REF against refs/tags/v* and exits non-zero', async () => {
    const noGuard = await parseYaml(compliantRelease)
    delete noGuard.jobs.guard
    expect(releaseTopologyViolations(noGuard, 'release.yml').some(violation => violation.includes('must define a guard job'))).toBe(true)

    const noSteps = await parseYaml(compliantRelease)
    delete noSteps.jobs.guard.steps
    expect(releaseTopologyViolations(noSteps, 'release.yml').some(violation => violation.includes('guard job must check'))).toBe(true)

    const malformedSteps = await parseYaml(compliantRelease)
    malformedSteps.jobs.guard.steps = [null, { uses: `actions/checkout@${SHA}` }, { run: 'echo ok' }]
    expect(releaseTopologyViolations(malformedSteps, 'release.yml').some(violation => violation.includes('guard job must check'))).toBe(true)

    const noRefCheck = await parseYaml(compliantRelease)
    noRefCheck.jobs.guard.steps = [{ run: 'echo "$GITHUB_REF"; exit 1' }]
    expect(releaseTopologyViolations(noRefCheck, 'release.yml').some(violation => violation.includes('guard job must check'))).toBe(true)

    const noTagPattern = await parseYaml(compliantRelease)
    noTagPattern.jobs.guard.steps = [{ run: 'echo "$GITHUB_REF"; exit 1' }]
    expect(releaseTopologyViolations(noTagPattern, 'release.yml').some(violation => violation.includes('guard job must check'))).toBe(true)

    const missingGithubRef = await parseYaml(compliantRelease)
    missingGithubRef.jobs.guard.steps = [{ run: 'case "$REF" in refs/tags/v*) ;; *) exit 1 ;; esac' }]
    expect(releaseTopologyViolations(missingGithubRef, 'release.yml').some(violation => violation.includes('guard job must check'))).toBe(true)

    const zeroExit = await parseYaml(compliantRelease)
    zeroExit.jobs.guard.steps = [{ run: 'case "$GITHUB_REF" in refs/tags/v*) ;; *) exit 0 ;; esac' }]
    expect(releaseTopologyViolations(zeroExit, 'release.yml').some(violation => violation.includes('guard job must check'))).toBe(true)
  })

  it('requires the guard to verify to candidate to publish dependency chain', async () => {
    const arrayNeeds = await parseYaml(compliantRelease)
    arrayNeeds.jobs.verify.needs = ['guard']
    expect(releaseTopologyViolations(arrayNeeds, 'release.yml')).toEqual([])

    const noVerifyNeed = await parseYaml(compliantRelease)
    delete noVerifyNeed.jobs.verify.needs
    expect(releaseTopologyViolations(noVerifyNeed, 'release.yml').some(violation => violation.includes('verify must declare needs: guard'))).toBe(true)

    const candidateMiss = await parseYaml(compliantRelease)
    candidateMiss.jobs.candidate.needs = ['guard']
    expect(releaseTopologyViolations(candidateMiss, 'release.yml').some(violation => violation.includes('candidate must declare needs: verify'))).toBe(true)

    const publishWrong = await parseYaml(compliantRelease)
    publishWrong.jobs.publish.needs = 'verify'
    expect(releaseTopologyViolations(publishWrong, 'release.yml').some(violation => violation.includes('publish must declare needs: candidate'))).toBe(true)

    const noPublish = await parseYaml(compliantRelease)
    delete noPublish.jobs.publish
    expect(releaseTopologyViolations(noPublish, 'release.yml').some(violation => violation.includes('publish must declare needs: candidate'))).toBe(true)
  })

  it('fails release jobs that drift off the pinned runner image', async () => {
    const document = await parseYaml(compliantRelease)
    document.jobs.candidate['runs-on'] = 'ubuntu-latest'
    const violations = releaseTopologyViolations(document, 'release.yml')
    expect(violations.some(violation => violation.includes('ubuntu-latest'))).toBe(true)
    expect(violations.some(violation => violation.includes('job verify must run'))).toBe(false)
  })

  it('fails any dependency cache inside the release supply chain', async () => {
    const document = await parseYaml(compliantRelease)
    document.jobs.candidate.steps[0].with.cache = 'pnpm'
    expect(releaseTopologyViolations(document, 'release.yml').some(violation => violation.includes('dependency cache'))).toBe(true)

    const disabled = await parseYaml(compliantRelease)
    disabled.jobs.candidate.steps[0].with.cache = false
    expect(releaseTopologyViolations(disabled, 'release.yml')).toEqual([])
  })

  it('validates OIDC job actions against the pinned allowlist', async () => {
    const withPnpm = await parseYaml(compliantRelease)
    withPnpm.jobs.publish.steps.splice(1, 0, { uses: `pnpm/action-setup@${SHA} # v6.1.1` })
    expect(releaseTopologyViolations(withPnpm, 'release.yml').some(violation => violation.includes('forbidden action'))).toBe(true)

    const disallowed = await parseYaml(compliantRelease)
    disallowed.jobs.publish.steps[0].uses = `evil/action@${SHA}`
    expect(releaseTopologyViolations(disallowed, 'release.yml').some(violation => violation.includes('forbidden action'))).toBe(true)

    const unpinned = await parseYaml(compliantRelease)
    unpinned.jobs.publish.steps[0].uses = 'actions/checkout'
    expect(releaseTopologyViolations(unpinned, 'release.yml').some(violation => violation.includes('must be pinned'))).toBe(true)

    const mutable = await parseYaml(compliantRelease)
    mutable.jobs.publish.steps[0].uses = 'actions/checkout@v4'
    expect(releaseTopologyViolations(mutable, 'release.yml').some(violation => violation.includes('must be pinned'))).toBe(true)

    const jobUses = await parseYaml(compliantRelease)
    jobUses.jobs.publish.uses = `evil/action@${SHA}`
    expect(releaseTopologyViolations(jobUses, 'release.yml').some(violation => violation.includes('forbidden action'))).toBe(true)

    const allAllowed = await parseYaml(compliantRelease)
    allAllowed.jobs.publish.steps.push({ uses: `actions/download-artifact@${SHA}` }, { uses: `actions/upload-artifact@${SHA}` })
    expect(releaseTopologyViolations(allAllowed, 'release.yml')).toEqual([])
  })

  it('treats write-all as trusted and rejects it outright in topology', async () => {
    const writeAll = await parseYaml(compliantRelease)
    writeAll.jobs.publish.permissions = 'write-all'
    writeAll.jobs.publish.steps[0].uses = 'actions/checkout@v4'
    const violations = releaseTopologyViolations(writeAll, 'release.yml')
    expect(violations.some(violation => violation.includes('grants write-all'))).toBe(true)
    expect(violations.some(violation => violation.includes('must be pinned'))).toBe(true)
  })

  it('rejects extra permission scopes in an OIDC job', async () => {
    const extraWrite = await parseYaml(compliantRelease)
    extraWrite.jobs.publish.permissions.attestations = 'write'
    expect(releaseTopologyViolations(extraWrite, 'release.yml').some(violation => violation.includes('attestations') && violation.includes('beyond contents+id-token'))).toBe(true)

    const extraRead = await parseYaml(compliantRelease)
    extraRead.jobs.publish.permissions.actions = 'read'
    expect(releaseTopologyViolations(extraRead, 'release.yml').some(violation => violation.includes('actions') && violation.includes('beyond contents+id-token'))).toBe(true)
  })

  it('fails forbidden install, build, pack and fetch commands in an OIDC job', async () => {
    const commands = [
      'pnpm run build',
      'pnpm -r build',
      'npm run build',
      'pnpm i',
      'pnpm --dir packages/bundle pack',
      'npx foo',
      'node -e "console.log(1)"',
      'node scripts/check-pack.mjs',
    ]
    for (const command of commands) {
      const document = await parseYaml(compliantRelease)
      document.jobs.publish.steps.push({ run: command })
      const violations = releaseTopologyViolations(document, 'release.yml')
      expect(violations.length).toBeGreaterThan(0)
    }
  })

  it('tolerates malformed job entries without inventing findings', async () => {
    const document = await parseYaml(compliantRelease)
    document.jobs.candidate = null
    document.jobs.publish.steps = [null, { run: 'node scripts/release-publish.mjs --x' }]
    const violations = releaseTopologyViolations(document, 'release.yml')
    expect(violations.some(violation => violation.includes('candidate must declare needs: verify'))).toBe(true)
    expect(violations.some(violation => violation.includes('forbidden command'))).toBe(false)
  })
})

describe('analyzeWorkflow', () => {
  it('reports yaml parse failure instead of crashing', () => {
    const violations = analyzeWorkflow(':\n  - [unclosed', 'w.yml')
    expect(violations.some(violation => violation.includes('does not parse'))).toBe(true)
  })

  it('reports unparseable uses lines alongside a yaml parse failure', () => {
    const violations = analyzeWorkflow('uses: "unterminated\n:\n  - [unclosed', 'w.yml')
    expect(violations.some(violation => violation.includes('does not parse'))).toBe(true)
    expect(violations.some(violation => violation.includes('cannot be parsed'))).toBe(true)
  })

  it('aggregates pin, permission, trigger and timeout violations of one source', () => {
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
    expect(violations.some(violation => violation.includes('timeout-minutes'))).toBe(true)
  })

  it('fails closed on flow-style uses statements', () => {
    const source = [
      'on: push',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  x:',
      '    timeout-minutes: 5',
      `    steps: [{ uses: actions/checkout@${SHA} }]`,
    ].join('\n')
    const violations = analyzeWorkflow(source, 'w.yml')
    expect(violations.some(violation => violation.includes('no matching raw uses line'))).toBe(true)
  })

  it('accepts quoted uses values and single-quoted snapshots', () => {
    const source = [
      'on: push',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  x:',
      '    timeout-minutes: 5',
      '    steps:',
      `      - uses: "actions/checkout@${SHA}" # v7.0.1`,
      `      - uses: 'actions/setup-node@${SHA}' # v7.2.0`,
    ].join('\n')
    expect(analyzeWorkflow(source, 'w.yml')).toEqual([])
  })

  it('fails a two-token comment and a missing comment', () => {
    const withExtraComment = [
      'on: push',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  x:',
      '    timeout-minutes: 5',
      '    steps:',
      `      - uses: actions/checkout@${SHA} # v7.0.1 pinned`,
    ].join('\n')
    expect(analyzeWorkflow(withExtraComment, 'w.yml').some(violation => violation.includes('readability comment'))).toBe(true)

    const withoutComment = withExtraComment.replace(' # v7.0.1 pinned', '')
    expect(analyzeWorkflow(withoutComment, 'w.yml').some(violation => violation.includes('readability comment'))).toBe(true)
  })

  it('fails a mutable external reference and a missing local reusable workflow', () => {
    const mutable = [
      'on: push',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  call:',
      '    timeout-minutes: 5',
      '    uses: owner/repo/.github/workflows/verify.yml@v1 # v1.2.3',
    ].join('\n')
    expect(analyzeWorkflow(mutable, 'w.yml').some(violation => violation.includes('mutable reference'))).toBe(true)

    const missingLocal = mutable.replace('owner/repo/.github/workflows/verify.yml@v1 # v1.2.3', './wf/missing.yml')
    expect(analyzeWorkflow(missingLocal, 'w.yml', '/nonexistent-root').some(violation => violation.includes('does not resolve'))).toBe(true)
  })

  it('accepts pinned external reusable workflows and resolves local ones', () => {
    const root = scratch()
    mkdirSync(join(root, 'wf'), { recursive: true })
    writeFileSync(join(root, 'wf', 'ci.yml'), 'on: push\n')
    const local = [
      'on: push',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  call:',
      '    timeout-minutes: 5',
      '    uses: ./wf/ci.yml',
    ].join('\n')
    expect(analyzeWorkflow(local, 'w.yml', root)).toEqual([])

    const external = [
      'on: push',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  call:',
      '    timeout-minutes: 5',
      `    uses: owner/repo/.github/workflows/verify.yml@${SHA} # v1.2.3`,
    ].join('\n')
    expect(analyzeWorkflow(external, 'w.yml', root)).toEqual([])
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
    const errors: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    const result = main(undefined)
    expect(result).toBe(analyzeWorkflowDirectory().length === 0 ? 0 : 1)
    expect([...logs, ...errors].join('\n')).toContain('[workflow-security]')
  })
})

describe('direct invocation of the CLI entry', () => {
  it('runs the analysis as a command', async () => {
    const script = fileURLToPath(new URL('../../scripts/check-workflow-security.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const logs: string[] = []
    const errors: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    process.argv = [process.execPath, script]
    process.exitCode = undefined
    try {
      // The query-string import is intentional: it re-evaluates the module so
      // the top-level CLI entry guard can be exercised as a subprocess entry.
      await import('../../scripts/check-workflow-security.mjs?direct=' + String(Math.random()))
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    expect([...logs, ...errors].join('\n')).toContain('[workflow-security]')
  })

  it('does nothing when argv[1] is absent', async () => {
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const logs: string[] = []
    const errors: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    process.argv = [process.execPath]
    process.exitCode = undefined
    try {
      // The query-string import is intentional: it re-evaluates the module so
      // the top-level CLI entry guard can be exercised as a subprocess entry.
      await import('../../scripts/check-workflow-security.mjs?direct-missing=' + String(Math.random()))
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    expect(logs).toEqual([])
    expect(errors).toEqual([])
  })
})
