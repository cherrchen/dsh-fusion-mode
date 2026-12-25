import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VirtualFileSystem, virtualFsModule } from './m8e-eng-tooling-virtual-fs'

/**
 * Version, compatibility and release tooling. These scripts read the
 * repository manifests and drive git; the cases below serve an explicit
 * virtual repository and a recorded git/npm, then assert the exact files that
 * would be written, the commands that would run and the verdicts that would be
 * printed.
 */

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

interface Captured {
  logs: string[]
  errors: string[]
  exitCode: typeof process.exitCode
  stdout: string
}

function capture(): { streams: Captured; restore: () => void } {
  const streams: Captured = { logs: [], errors: [], exitCode: undefined, stdout: '' }
  const log = vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { streams.logs.push(values.map(String).join(' ')) })
  const error = vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { streams.errors.push(values.map(String).join(' ')) })
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => { streams.stdout += String(chunk); return true }) as typeof process.stdout.write)
  return {
    streams,
    restore: () => { log.mockRestore(); error.mockRestore(); write.mockRestore() },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('node:fs')
  vi.doUnmock('node:child_process')
  vi.doUnmock('node:module')
  vi.doUnmock('../../scripts/lib/npm-cli.mjs')
  vi.resetModules()
})

interface GitResult {
  status?: number | null
  stdout?: string
  stderr?: string
  error?: Error
}

function gitMock(handler: (args: string[]) => GitResult = () => ({ status: 0, stdout: '' })) {
  const calls: string[][] = []
  vi.doMock('node:child_process', () => ({
    spawnSync: (command: string, args: string[]) => {
      calls.push([command, ...args])
      const result = handler(args)
      return { status: result.status ?? 0, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error }
    },
  }))
  return calls
}

function versionTree(bundleVersion = '0.1.0'): VirtualFileSystem {
  const tree = new VirtualFileSystem(REPO_ROOT)
  const manifest = (name: string, version: string) => JSON.stringify({ name, version, private: true }, null, 2) + '\n'
  tree.addFile('package.json', manifest('workspace', bundleVersion))
  tree.addFile('packages/bundle/package.json', manifest('dsh-fusion-preset', bundleVersion))
  tree.addFile('packages/contracts/package.json', manifest('@dsh-fusion-preset/contracts', bundleVersion))
  tree.addFile('packages/host/package.json', manifest('@dsh-fusion-preset/host', bundleVersion))
  tree.addFile('packages/client/package.json', manifest('@dsh-fusion-preset/client', bundleVersion))
  return tree
}

async function runBump(
  tree: VirtualFileSystem,
  argv: string[],
  handler?: (args: string[]) => GitResult,
  options: { plainReadFailure?: string } = {},
) {
  const { streams, restore } = capture()
  const savedArgv = process.argv
  process.argv = ['/node', 'bump-version.mjs', ...argv]
  const base = await virtualFsModule(tree)
  const readFileSync = base.readFileSync as (path: string | URL, encoding?: string) => string | Buffer
  vi.doMock('node:fs', () => ({
    ...base,
    readFileSync: (path: string | URL, encoding?: string) => {
      if (options.plainReadFailure !== undefined && String(path).endsWith(options.plainReadFailure)) throw new String('plain-read-failure')
      return readFileSync(path, encoding)
    },
  }))
  const calls = gitMock(handler)
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/bump-version.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    process.argv = savedArgv
    vi.doUnmock('node:fs')
    vi.doUnmock('node:child_process')
    restore()
  }
  return { ...streams, calls, thrown, exitCode: process.exitCode, tree }
}

describe('version bump', () => {
  it('bumps patch, minor and major for every release manifest', async () => {
    const cases: Array<[string, string]> = [['patch', '0.1.1'], ['minor', '0.2.0'], ['major', '1.0.0'], ['1.2.3', '1.2.3']]
    for (const [bump, expected] of cases) {
      const tree = versionTree()
      const result = await runBump(tree, [bump])
      expect(result.errors).toEqual([])
      expect(result.logs[0]).toBe(`0.1.0 -> ${expected}`)
      expect(result.logs[1]).toBe(`packages/bundle/package.json updated (not committed). Next: commit, then tag v${expected} or rerun with --tag.`)
      for (const manifest of ['package.json', 'packages/bundle/package.json', 'packages/contracts/package.json', 'packages/host/package.json', 'packages/client/package.json']) {
        expect(String(tree.readFile(manifest))).toContain(`"version": "${expected}"`)
      }
      expect(result.calls).toEqual([])
      process.exitCode = undefined
    }
  })

  it('derives the next prerelease from a stable version and from an existing prerelease', async () => {
    const stable = await runBump(versionTree('0.2.0'), ['prerelease', '--pre', 'rc'])
    expect(stable.logs[0]).toBe('0.2.0 -> 0.2.1-rc.1')

    const bare = await runBump(versionTree('0.2.0'), ['prerelease'])
    expect(bare.logs[0]).toBe('0.2.0 -> 0.2.1-1.1')

    const increment = await runBump(versionTree('0.2.0-rc.1'), ['prerelease'])
    expect(increment.logs[0]).toBe('0.2.0-rc.1 -> 0.2.0-rc.2')

    const identityChange = await runBump(versionTree('0.2.0-rc.1'), ['prerelease', '--pre', 'beta'])
    expect(identityChange.logs[0]).toBe('0.2.0-rc.1 -> 0.2.0-beta.1')

    const withoutCounter = await runBump(versionTree('0.2.0-rc'), ['prerelease'])
    expect(withoutCounter.logs[0]).toBe('0.2.0-rc -> 0.2.0-rc.1')
  })

  it('suffixes a released bump with the requested prerelease identifier', async () => {
    const result = await runBump(versionTree('0.1.0'), ['minor', '--pre', 'rc.1'])
    expect(result.logs[0]).toBe('0.1.0 -> 0.2.0-rc.1')
  })

  it('refuses an invalid bump kind, an unchanged version and malformed arguments', async () => {
    const invalidKind = await runBump(versionTree(), ['not-a-version'])
    expect(invalidKind.errors[0]).toContain('Invalid version or bump kind: not-a-version')
    expect(invalidKind.exitCode).toBe(1)

    const unchanged = await runBump(versionTree(), ['0.1.0'])
    expect(unchanged.errors[0]).toBe('Version is already 0.1.0')

    const malformedCurrent = versionTree('not-semver')
    const prerelease = await runBump(malformedCurrent, ['prerelease'])
    expect(prerelease.errors[0]).toBe('Current version not-semver is not valid semver')

    const patch = await runBump(versionTree('not-semver'), ['patch'])
    expect(patch.errors[0]).toBe('Current version not-semver is not valid semver')

    for (const argv of [[], ['patch', 'minor'], ['--unknown'], ['--pre'], ['--pre', '--tag', 'patch']]) {
      const result = await runBump(versionTree(), argv)
      expect(result.exitCode).toBe(1)
      expect(result.errors[0]).toMatch(/Exactly one version argument is required|Unknown option: --unknown|--pre requires an identifier/)
    }
  })

  it('reports a manifest that lost its version field', async () => {
    const tree = versionTree()
    tree.addFile('packages/client/package.json', JSON.stringify({ name: '@dsh-fusion-preset/client' }) + '\n')
    const result = await runBump(tree, ['patch'])
    expect(result.errors[0]).toBe('Could not find the "version" field in packages/client/package.json')
  })

  it('prints a thrown non-Error value through the shared failure path', async () => {
    const result = await runBump(versionTree(), ['patch'], undefined, { plainReadFailure: 'packages/bundle/package.json' })
    expect(result.exitCode).toBe(1)
    expect(result.errors[0]).toBe('plain-read-failure')
  })

  it('refuses a tag that already exists before touching any manifest', async () => {
    const tree = versionTree()
    const before = String(tree.readFile('packages/bundle/package.json'))
    const result = await runBump(tree, ['patch', '--tag'], args => (
      args[0] === 'tag' && args[1] === '-l' ? { status: 0, stdout: 'v0.1.1\n' } : { status: 0, stdout: '' }
    ))
    expect(result.errors[0]).toBe('Tag v0.1.1 already exists')
    expect(String(tree.readFile('packages/bundle/package.json'))).toBe(before)
  })

  it('commits and tags when only the release manifests changed', async () => {
    const tree = versionTree()
    const result = await runBump(tree, ['patch', '--tag'], args => {
      if (args[0] === 'status') return { status: 0, stdout: ' M package.json\n M packages/host/package.json\n?? scratch.txt\n\n M packages/bundle/package.json\nMM packages/client/package.json\nR  packages/contracts/package.json\n' }
      return { status: 0, stdout: '' }
    })
    expect(result.errors).toEqual([])
    expect(result.logs).toContain('Committed the release manifests and created annotated tag v0.1.1.')
    expect(result.logs).toContain('Publish it with: git push origin main --follow-tags')
    expect(result.calls).toContainEqual(['git', 'add', 'package.json', 'packages/bundle/package.json', 'packages/client/package.json', 'packages/contracts/package.json', 'packages/host/package.json'])
    expect(result.calls).toContainEqual(['git', 'commit', '-m', 'chore(release): v0.1.1'])
    expect(result.calls).toContainEqual(['git', 'tag', '-a', 'v0.1.1', '-m', 'v0.1.1'])
  })

  it('refuses to tag a tree with unrelated changes', async () => {
    const result = await runBump(versionTree(), ['patch', '--tag'], args => (
      args[0] === 'status'
        ? {
          status: 0,
          stdout: ' M scripts/bump-version.mjs\n'
            + '?? allowed\n'
            + ' D packages/host/package.json\n'
            + 'D  packages/client/package.json\n'
            + 'MD packages/contracts/package.json\n',
        }
        : { status: 0, stdout: '' }
    ))
    expect(result.errors?.[0]).toContain('Refusing to tag: the working tree has changes other than the release manifests:')
    const output = result.errors?.join('\n') ?? ''
    expect(output).toContain(' M scripts/bump-version.mjs')
    expect(output).toContain(' D packages/host/package.json')
    expect(output).toContain('D  packages/client/package.json')
    expect(output).toContain('MD packages/contracts/package.json')
    expect(output).not.toContain('?? allowed')
  })

  it('falls back to stdout and then an empty detail when git prints no stderr', async () => {
    const onlyStdout = await runBump(versionTree(), ['patch', '--tag'], () => ({ status: 1, stdout: 'stdout-only' }))
    expect(onlyStdout.errors[0]).toBe('git tag -l v0.1.1 failed:\nstdout-only')

    const silent = await runBump(versionTree(), ['patch', '--tag'], () => ({ status: 1 }))
    expect(silent.errors[0]).toBe('git tag -l v0.1.1 failed:\n')
  })

  it('reports a failing git command and a spawn error', async () => {
    const failed = await runBump(versionTree(), ['patch', '--tag'], args => (
      args[0] === 'status' ? { status: 128, stdout: '', stderr: 'fatal: not a git repository\n' }
        : args[0] === 'tag' && args[1] === '-l' ? { status: 0, stdout: '' } : { status: 0, stdout: '' }
    ))
    expect(failed.errors[0]).toBe('git status --porcelain failed:\nfatal: not a git repository')

    const spawnFailure = await runBump(versionTree(), ['patch', '--tag'], () => ({ error: new Error('git missing') }))
    expect(spawnFailure.errors[0]).toBe('git missing')
  })
})

interface ReleaseCommit {
  hash: string
  subject: string
}

function releaseTree(repository: unknown): VirtualFileSystem {
  const tree = new VirtualFileSystem(REPO_ROOT)
  tree.addFile('packages/bundle/package.json', JSON.stringify({ name: 'dsh-fusion-preset', repository }) + '\n')
  return tree
}

function releaseGit(tags: string[], commits: ReleaseCommit[], failure?: GitResult) {
  return gitMock(args => {
    if (failure !== undefined) return failure
    if (args[0] === 'tag') return { status: 0, stdout: tags.map(tag => tag + '\n').join('') }
    if (args[0] === 'log') return { status: 0, stdout: commits.map(commit => commit.hash + '\u0000' + commit.subject + '\n').join('') }
    return { status: 0, stdout: '' }
  })
}

async function runReleaseNotes(
  tree: VirtualFileSystem,
  argv: string[],
  tags: string[],
  commits: ReleaseCommit[],
  failure?: GitResult,
  options: { plainReadFailure?: string } = {},
) {
  const { streams, restore } = capture()
  const savedArgv = process.argv
  process.argv = ['/node', 'release-notes.mjs', ...argv]
  const base = await virtualFsModule(tree)
  const readFileSync = base.readFileSync as (path: string | URL, encoding?: string) => string | Buffer
  vi.doMock('node:fs', () => ({
    ...base,
    readFileSync: (path: string | URL, encoding?: string) => {
      if (options.plainReadFailure !== undefined && String(path).endsWith(options.plainReadFailure)) throw new String('plain-release-failure')
      return readFileSync(path, encoding)
    },
  }))
  const calls = releaseGit(tags, commits, failure)
  vi.resetModules()
  try {
    await import('../../scripts/release-notes.mjs?case=' + String(Math.random()))
  } finally {
    process.argv = savedArgv
    vi.doUnmock('node:fs')
    vi.doUnmock('node:child_process')
    restore()
  }
  return { ...streams, calls, exitCode: process.exitCode }
}

describe('release notes', () => {
  const repository = { url: 'git+https://github.com/cherrchen/dsh-fusion-preset.git' }

  it('renders every conventional section for the first release', async () => {
    const commits: ReleaseCommit[] = [
      { hash: 'a'.repeat(40), subject: 'feat(client): add the workbench pane' },
      { hash: 'b'.repeat(40), subject: 'fix(host): settle the approval once' },
      { hash: 'c'.repeat(40), subject: 'perf: warm the projection' },
      { hash: 'd'.repeat(40), subject: 'refactor(store)!: split the reader' },
      { hash: 'e'.repeat(40), subject: 'docs: document the gate' },
      { hash: 'f'.repeat(40), subject: 'chore: drop the leftover' },
      { hash: '1'.repeat(40), subject: 'Merge the release branch' },
    ]
    const result = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], ['v0.0.9'], commits)
    expect(result.errors).toEqual([])
    expect(result.stdout).toContain('## v0.1.0')
    expect(result.stdout).toContain('### Features')
    expect(result.stdout).toContain('- **client**: add the workbench pane ([`aaaaaaa`](https://github.com/cherrchen/dsh-fusion-preset/commit/' + 'a'.repeat(40) + '))')
    expect(result.stdout).toContain('### Bug Fixes')
    expect(result.stdout).toContain('### Improvements')
    expect(result.stdout).toContain('- ⚠️ **Breaking:** **store**: split the reader')
    expect(result.stdout).toContain('### Documentation')
    expect(result.stdout).toContain('### Other Changes')
    expect(result.stdout).toContain('- drop the leftover ([')
    expect(result.stdout).toContain('- Merge the release branch ([')
    expect(result.stdout).toContain('**Full Changelog**: https://github.com/cherrchen/dsh-fusion-preset/compare/v0.0.9...v0.1.0')
    expect(result.calls).toContainEqual(['git', 'log', '--pretty=%H%x00%s', 'v0.0.9..v0.1.0'])
  })

  it('uses the whole tag as the range when no earlier release exists', async () => {
    const result = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], ['v0.1.0'], [
      { hash: 'a'.repeat(40), subject: 'feat: first' },
    ])
    expect(result.calls).toContainEqual(['git', 'log', '--pretty=%H%x00%s', 'v0.1.0'])
    expect(result.stdout).not.toContain('Full Changelog')
  })

  it('refuses an invocation without a tag or with --help', async () => {
    for (const argv of [[], ['--help']]) {
      const result = await runReleaseNotes(releaseTree(repository), argv, [], [])
      expect(result.exitCode).toBe(1)
      expect(result.errors[0]).toBe('Usage: node scripts/release-notes.mjs <tag>   (e.g. v0.1.0; prints markdown to stdout)')
      process.exitCode = undefined
    }
  })

  it('refuses an empty commit range', async () => {
    const result = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], [], [])
    expect(result.exitCode).toBe(1)
    expect(result.errors[0]).toBe('No commits found in range v0.1.0')
  })

  it('requires a GitHub repository URL for the commit links', async () => {
    const result = await runReleaseNotes(releaseTree({ url: 'https://gitlab.com/x/y.git' }), ['v0.1.0'], [], [
      { hash: 'a'.repeat(40), subject: 'feat: first' },
    ])
    expect(result.exitCode).toBe(1)
    expect(result.errors[0]).toBe('packages/bundle/package.json repository.url must point at GitHub for release note links')
  })

  it('reports a failing git command and a spawn error', async () => {
    const failed = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], [], [], { status: 1, stdout: '', stderr: 'bad revision\n' })
    expect(failed.errors[0]).toBe('git tag --sort=-creatordate failed:\nbad revision')

    const onlyStdout = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], [], [], { status: 1, stdout: 'stdout-only' })
    expect(onlyStdout.errors[0]).toBe('git tag --sort=-creatordate failed:\nstdout-only')

    const silent = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], [], [], { status: 1 })
    expect(silent.errors[0]).toBe('git tag --sort=-creatordate failed:\n')

    const spawnFailure = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], [], [], { error: new Error('git missing') })
    expect(spawnFailure.errors[0]).toBe('git missing')
  })

  it('requires a repository field at all and reports a non-Error failure', async () => {
    const missing = await runReleaseNotes(releaseTree(undefined), ['v0.1.0'], [], [
      { hash: 'a'.repeat(40), subject: 'feat: first' },
    ])
    expect(missing.errors[0]).toBe('packages/bundle/package.json repository.url must point at GitHub for release note links')

    const plain = await runReleaseNotes(releaseTree(repository), ['v0.1.0'], [], [
      { hash: 'a'.repeat(40), subject: 'feat: first' },
    ], undefined, { plainReadFailure: 'packages/bundle/package.json' })
    expect(plain.errors[0]).toBe('plain-release-failure')
  })
})

const CONTRACT = `export const SUPPORTED_DSH_RELEASES = ['0.2.2-rc.5']
export const MINIMUM_COMPATIBLE_DSH_RELEASE = '0.2.2-rc.5'
export const REQUIRED_CORE_PACKAGES = ['@deepseek-ai/dsh-core']
export const OPTIONAL_CORE_PACKAGES = ['@deepseek-ai/dsh-optional']
export const HOST_SERVICE_PACKAGES = ['@deepseek-ai/dsh-host-service']
`

interface CompatFixture {
  contract?: string
  bundle?: Record<string, unknown>
  root?: Record<string, unknown>
  installed?: Record<string, string | undefined>
  anchored?: Record<string, string | undefined>
  anchor?: Record<string, string>
}

function compatBundle(overrides: Record<string, unknown> = {}) {
  return {
    name: 'dsh-fusion-preset',
    private: false,
    peerDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5', '@deepseek-ai/dsh-core': '0.2.2-rc.5', yaml: '^2.0.0' },
    dependencies: { yaml: '^2.0.0' },
    ...overrides,
  }
}

function compatRoot(overrides: Record<string, unknown> = {}) {
  return { private: true, devDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5', typescript: '^5.0.0' }, ...overrides }
}

async function runCompat(fixture: CompatFixture = {}) {
  const { streams, restore } = capture()
  const contract = fixture.contract ?? CONTRACT
  const bundle = fixture.bundle ?? compatBundle()
  const root = fixture.root ?? compatRoot()
  const installed = fixture.installed ?? {
    '@deepseek-ai/dsh-core': '0.2.2-rc.5',
    '@deepseek-ai/dsh-optional': '0.2.2-rc.5',
    '@deepseek-ai/dsh-host-service': '0.2.2-rc.5',
  }
  const anchor = fixture.anchor ?? { '@deepseek-ai/dsh/package.json': '/virtual/node_modules/@deepseek-ai/dsh/package.json' }
  const files: Record<string, string> = {
    'packages/host/src/compat/dsh-version.ts': contract,
    'packages/bundle/package.json': JSON.stringify(bundle),
    'package.json': JSON.stringify(root),
  }
  vi.doMock('node:fs', async importOriginal => {
    const real = await importOriginal<typeof import('node:fs')>()
    return {
      ...real,
      readFileSync: (path: string | URL, _encoding?: string) => {
        const key = String(path).replace(/\\/g, '/')
        for (const [suffix, content] of Object.entries(files)) if (key.endsWith(suffix)) return content
        throw new Error('unexpected read ' + key)
      },
    }
  })
  const anchored = fixture.anchored ?? {}
  const topRequire = (specifier: string) => {
    const version = installed[specifier.replace(/\/package\.json$/u, '')]
    if (version === undefined) throw new Error('MODULE_NOT_FOUND')
    return { version }
  }
  topRequire.resolve = (specifier: string) => {
    const resolved = anchor[specifier]
    if (resolved === undefined) throw new Error('MODULE_NOT_FOUND')
    return resolved
  }
  const anchoredRequire = (specifier: string) => {
    const version = anchored[specifier.replace(/\/package\.json$/u, '')]
    if (version === undefined) throw new Error('MODULE_NOT_FOUND')
    return { version }
  }
  vi.doMock('node:module', () => ({
    createRequire: (from?: string) => from !== undefined && from.includes('@deepseek-ai/dsh/package.json') ? anchoredRequire : topRequire,
  }))
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/check-dsh-compat.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    vi.doUnmock('node:fs')
    vi.doUnmock('node:module')
    restore()
  }
  return { ...streams, thrown, exitCode: process.exitCode }
}

describe('compatibility gate', () => {
  it('accepts a coherent allowlist, peer set, dev pin and installed tree', async () => {
    const result = await runCompat()
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[compat] allowlist: 0.2.2-rc.5')
    expect(result.logs).toContain('[compat] minimum compatible release: 0.2.2-rc.5')
    expect(result.logs).toContain('[compat] development pin: 0.2.2-rc.5')
    expect(result.logs).toContain('[compat] installed tree: 0.2.2-rc.5')
    expect(result.logs.at(-1)).toBe('[compat] allowlist, peerDependencies, development pin and installed tree agree')
  })

  it('rejects package-shape violations', async () => {
    const result = await runCompat({
      contract: CONTRACT.replace("MINIMUM_COMPATIBLE_DSH_RELEASE = '0.2.2-rc.5'", "MINIMUM_COMPATIBLE_DSH_RELEASE = '0.2.1'"),
      bundle: compatBundle({ private: true, dependencies: { '@dsh-fusion-preset/host': 'workspace:*' } }),
      root: compatRoot({ private: false }),
    })
    expect(result.thrown?.message).toBe('EXIT:1')
    const output = result.errors.join('\n')
    expect(output).toContain('MINIMUM_COMPATIBLE_DSH_RELEASE is 0.2.1 but the first allowlisted release is 0.2.2-rc.5')
    expect(output).toContain('the published bundle (packages/bundle/package.json) must not be private')
    expect(output).toContain('the workspace root (package.json) must be private')
    expect(output).toContain('@dsh-fusion-preset/host is a private workspace package and must not be a runtime dependency of the published bundle')
  })

  it('rejects peer drift and a missing required core peer', async () => {
    const result = await runCompat({
      bundle: compatBundle({ peerDependencies: { '@deepseek-ai/dsh': '^0.2.2-rc.5', yaml: '^2.0.0' } }),
    })
    expect(result.thrown?.message).toBe('EXIT:1')
    const output = result.errors.join('\n')
    expect(output).toContain('peerDependencies["@deepseek-ai/dsh"] is "^0.2.2-rc.5" but the allowlist is "0.2.2-rc.5"')
    expect(output).toContain('@deepseek-ai/dsh-core is a required core package but is not declared in peerDependencies')
  })

  it('rejects a missing, multiple or off-allowlist development pin', async () => {
    const multiple = await runCompat({
      root: compatRoot({ devDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5', '@deepseek-ai/dsh-agent': '0.2.2-rc.4' } }),
    })
    expect(multiple.errors.join('\n')).toContain('devDependencies pin several dsh releases (0.2.2-rc.4, 0.2.2-rc.5); pin exactly one')

    const none = await runCompat({ root: compatRoot({ devDependencies: {} }) })
    expect(none.errors.join('\n')).toContain('devDependencies pin no dsh release at all')

    const offList = await runCompat({ root: compatRoot({ devDependencies: { '@deepseek-ai/dsh': '0.2.1' } }) })
    expect(offList.errors.join('\n')).toContain('devDependencies pin 0.2.1, which is not on the allowlist')
  })

  it('reports a required, optional or host-service package that cannot be resolved', async () => {
    const missing = await runCompat({
      installed: { '@deepseek-ai/dsh-core': undefined, '@deepseek-ai/dsh-optional': undefined, '@deepseek-ai/dsh-host-service': '0.2.2-rc.5' },
    })
    expect(missing.errors.join('\n')).toContain('@deepseek-ai/dsh-core is required but not installed (run pnpm install)')

    const viaAnchor = await runCompat({
      contract: CONTRACT.replace(
        "REQUIRED_CORE_PACKAGES = ['@deepseek-ai/dsh-core']",
        "REQUIRED_CORE_PACKAGES = ['@deepseek-ai/dsh-core', '@deepseek-ai/dsh-host-service']",
      ),
      bundle: compatBundle({
        peerDependencies: {
          '@deepseek-ai/dsh': '0.2.2-rc.5',
          '@deepseek-ai/dsh-core': '0.2.2-rc.5',
          '@deepseek-ai/dsh-host-service': '0.2.2-rc.5',
          yaml: '^2.0.0',
        },
      }),
      installed: { '@deepseek-ai/dsh-core': '0.2.2-rc.5', '@deepseek-ai/dsh-optional': '0.2.2-rc.5' },
      anchored: { '@deepseek-ai/dsh-host-service': '0.2.2-rc.5' },
      anchor: { '@deepseek-ai/dsh/package.json': '/virtual/node_modules/@deepseek-ai/dsh/package.json' },
    })
    // The host-service copy still resolves through the runtime require, so the
    // installed tree remains coherent even though the top-level copy is absent.
    expect(viaAnchor.errors).toEqual([])
  })

  it('reports a mixed installed tree and an off-allowlist installed release', async () => {
    const mixed = await runCompat({
      contract: CONTRACT.replace(
        "OPTIONAL_CORE_PACKAGES = ['@deepseek-ai/dsh-optional']",
        "OPTIONAL_CORE_PACKAGES = ['@deepseek-ai/dsh-optional', '@deepseek-ai/dsh-extra']",
      ),
      installed: { '@deepseek-ai/dsh-core': '0.2.2-rc.5', '@deepseek-ai/dsh-optional': '0.2.2-rc.4', '@deepseek-ai/dsh-extra': undefined },
    })
    expect(mixed.errors.join('\n')).toContain('the installed tree mixes dsh releases: 0.2.2-rc.4, 0.2.2-rc.5')
    expect(mixed.logs.join('\n')).toContain('@deepseek-ai/dsh-extra (not installed)')

    const offList = await runCompat({
      installed: { '@deepseek-ai/dsh-core': '0.2.1', '@deepseek-ai/dsh-optional': '0.2.1', '@deepseek-ai/dsh-host-service': '0.2.1' },
    })
    expect(offList.errors.join('\n')).toContain('the installed tree is dsh 0.2.1, which is not on the allowlist')
  })

  it('treats absent dependency blocks as empty ones', async () => {
    const result = await runCompat({
      bundle: { name: 'dsh-fusion-preset', private: false, peerDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5', '@deepseek-ai/dsh-core': '0.2.2-rc.5' } },
      root: { private: true },
      installed: {},
    })
    const output = result.errors.join('\n')
    expect(output).toContain('devDependencies pin no dsh release at all')
    expect(output).toContain('@deepseek-ai/dsh-core is required but not installed (run pnpm install)')
  })

  it('treats an absent peer block as an empty peer set', async () => {
    const result = await runCompat({
      bundle: { name: 'dsh-fusion-preset', private: false },
      root: compatRoot(),
    })
    const output = result.errors.join('\n')
    expect(output).toContain('@deepseek-ai/dsh-core is a required core package but is not declared in peerDependencies')
  })

  it('refuses a contract that no longer exposes its declared lists', async () => {
    const missingArray = await runCompat({ contract: "export const MINIMUM_COMPATIBLE_DSH_RELEASE = 'x'\n" })
    expect(missingArray.thrown?.message).toContain('SUPPORTED_DSH_RELEASES is not declared as an array literal')

    const emptyArray = await runCompat({ contract: CONTRACT.replace("SUPPORTED_DSH_RELEASES = ['0.2.2-rc.5']", 'SUPPORTED_DSH_RELEASES = []') })
    expect(emptyArray.thrown?.message).toContain('SUPPORTED_DSH_RELEASES is empty in src/compat/dsh-version.ts')

    const missingLiteral = await runCompat({ contract: CONTRACT.replace("MINIMUM_COMPATIBLE_DSH_RELEASE = '0.2.2-rc.5'", 'MINIMUM_COMPATIBLE_DSH_RELEASE = minimum') })
    expect(missingLiteral.thrown?.message).toContain('MINIMUM_COMPATIBLE_DSH_RELEASE is not declared as a string literal')
  })
})

const WORKSPACE = `packages:
  - .

minimumReleaseAge:
  - '@deepseek-ai/dsh@0.2.2-rc.5'
  - '@deepseek-ai/dsh-agent@0.2.2-rc.5'
  - '@deepseek-ai/dsh-agent@0.2.2-rc.5'
  - '@deepseek-ai/cordis@4.0.2'

# trailing comment
`

function upgradeTree(workspace = WORKSPACE): VirtualFileSystem {
  const tree = new VirtualFileSystem(REPO_ROOT)
  tree.addFile('package.json', JSON.stringify({
    name: 'workspace',
    private: true,
    devDependencies: {
      '@deepseek-ai/dsh': '0.2.2-rc.5',
      '@deepseek-ai/dsh-agent': '0.2.2-rc.5',
      '@deepseek-ai/cordis': '4.0.2',
      typescript: '^5.0.0',
    },
    peerDependencies: { '@deepseek-ai/dsh-core': '0.2.2-rc.5' },
    dependencies: { yaml: '^2.0.0' },
  }, null, 2) + '\n')
  tree.addFile('pnpm-workspace.yaml', workspace)
  return tree
}

async function runUpgrade(
  tree: VirtualFileSystem,
  argv: string[],
  npmResults: Record<string, string | Error> = {},
  resolved: Record<string, string> = {},
) {
  const { streams, restore } = capture()
  const savedArgv = process.argv
  process.argv = ['/node', 'upgrade-dsh.mjs', ...argv]
  vi.doMock('node:fs', async () => await virtualFsModule(tree))
  vi.doMock('../../scripts/lib/npm-cli.mjs', () => ({
    npmOutput: (args: string[]) => {
      const result = npmResults[args[0] === 'view' ? args[1] ?? '' : args[0] ?? '']
      if (result instanceof Error) throw result
      return result ?? ''
    },
  }))
  const requireModule = (specifier: string) => {
    const version = resolved[specifier.replace(/\/package\.json$/u, '')]
    if (version === undefined) throw new Error('MODULE_NOT_FOUND')
    return { version }
  }
  vi.doMock('node:module', () => ({ createRequire: () => requireModule }))
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/upgrade-dsh.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    process.argv = savedArgv
    vi.doUnmock('node:fs')
    vi.doUnmock('node:module')
    vi.doUnmock('../../scripts/lib/npm-cli.mjs')
    restore()
  }
  return { ...streams, thrown, tree }
}

describe('DSH upgrade lane', () => {
  const latest = '["0.2.0","0.2.1","0.2.2-rc.1","0.2.3-rc.2"]'

  it('repoints every DSH devDependency and the release-age allowances', async () => {
    const tree = upgradeTree()
    const result = await runUpgrade(tree, ['0.2.3'], {
      '@deepseek-ai/dsh': latest,
      '@deepseek-ai/dsh@0.2.3': '"^4.1.0"',
    })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[upgrade] cordis pin: 4.1.0')
    expect(result.logs).toContain('[upgrade] pinned 0.2.3')
    expect(result.logs).toContain('[upgrade] devDependencies rewritten: 3')
    expect(result.logs).toContain('[upgrade] release-age allowances rewritten: 4')
    expect(result.logs).toContain('[upgrade] next: pnpm install --no-frozen-lockfile --config.minimumReleaseAge=0')
    const manifest = JSON.parse(String(tree.readFile('package.json')))
    expect(manifest.devDependencies['@deepseek-ai/dsh']).toBe('0.2.3')
    expect(manifest.devDependencies['@deepseek-ai/dsh-agent']).toBe('0.2.3')
    expect(manifest.devDependencies['@deepseek-ai/cordis']).toBe('4.1.0')
    expect(manifest.devDependencies.typescript).toBe('^5.0.0')
    const workspace = String(tree.readFile('pnpm-workspace.yaml'))
    expect(workspace).toContain("  - '@deepseek-ai/dsh@0.2.3'")
    expect(workspace).toContain("  - '@deepseek-ai/cordis@4.1.0'")
    expect(workspace).toContain('# BEGIN DSH probe overrides')
    expect(workspace).toContain("  '@deepseek-ai/cordis': '4.1.0'")
    expect(workspace).toContain("  '@deepseek-ai/dsh-agent': '0.2.3'")
    expect(workspace).toContain("  '@deepseek-ai/dsh': '0.2.3'")
    expect(workspace.trimEnd().endsWith('# END DSH probe overrides')).toBe(true)
  })

  it('selects the common Cordis patch for the early 0.3.0 RCs and their plugins', async () => {
    const result = await runUpgrade(upgradeTree(), ['0.3.0-rc.1'], {
      '@deepseek-ai/dsh@0.3.0-rc.1': '"~4.2.0"',
    })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[upgrade] cordis pin: 4.2.1')
  })

  it('pins the newest published prerelease when asked for it', async () => {
    const result = await runUpgrade(upgradeTree(), ['--latest-prerelease'], {
      '@deepseek-ai/dsh': latest,
      '@deepseek-ai/dsh@0.2.3-rc.2': '"~4.1.0"',
    })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[upgrade] pinned 0.2.3-rc.2')
    expect(result.logs).toContain('[upgrade] cordis pin: 4.1.0')
  })

  it('reports the newest prerelease without touching the repository', async () => {
    const tree = upgradeTree()
    const before = String(tree.readFile('package.json'))
    const result = await runUpgrade(tree, ['--print-latest-prerelease'], { '@deepseek-ai/dsh': latest })
    expect(result.thrown?.message).toBe('EXIT:0')
    expect(result.logs).toEqual(['0.2.3-rc.2'])
    expect(String(tree.readFile('package.json'))).toBe(before)
  })

  it('refuses to report a prerelease when upstream published none', async () => {
    const result = await runUpgrade(upgradeTree(), ['--print-latest-prerelease'], { '@deepseek-ai/dsh': '["0.2.0"]' })
    expect(result.thrown?.message).toBe('@deepseek-ai/dsh has published no pre-release')
  })

  it('reports the resolved tree for every declared DSH package', async () => {
    const result = await runUpgrade(upgradeTree(), ['--print-installed'], {}, {
      '@deepseek-ai/dsh': '0.2.2-rc.5',
      '@deepseek-ai/dsh-core': '0.2.2-rc.5',
    })
    expect(result.thrown?.message).toBe('EXIT:0')
    expect(JSON.parse(result.logs[0]!)).toEqual({
      '@deepseek-ai/dsh': '0.2.2-rc.5',
      '@deepseek-ai/dsh-agent': null,
      '@deepseek-ai/dsh-core': '0.2.2-rc.5',
    })
  })

  it('prints usage and rejects a non-exact target', async () => {
    const usage = await runUpgrade(upgradeTree(), [])
    expect(usage.thrown?.message).toBe('EXIT:2')
    expect(usage.errors[0]).toBe('usage: node scripts/upgrade-dsh.mjs <version> | --latest-prerelease | --print-latest-prerelease | --print-installed')

    const invalid = await runUpgrade(upgradeTree(), ['latest'])
    expect(invalid.thrown?.message).toBe('EXIT:2')
    expect(invalid.errors[0]).toBe('[upgrade] "latest" is not an exact version')
  })

  it('refuses a compound cordis range from the upstream release', async () => {
    const result = await runUpgrade(upgradeTree(), ['0.2.3'], {
      '@deepseek-ai/dsh@0.2.3': '"^4.0.0 || ^4.1.0"',
    })
    expect(result.thrown?.message).toContain('is not a single exact, caret or tilde version')
  })

  it('refuses a workspace without a cordis release-age entry', async () => {
    const result = await runUpgrade(upgradeTree("packages:\n  - .\n"), ['0.2.3'], {
      '@deepseek-ai/dsh@0.2.3': '"^4.1.0"',
    })
    expect(result.thrown?.message).toBe('[upgrade] pnpm-workspace.yaml has no @deepseek-ai/cordis release-age entry to repoint')
  })

  it('refuses to replace custom workspace overrides', async () => {
    const workspace = WORKSPACE + '\noverrides:\n  left-pad: 1.0.0\n'
    const result = await runUpgrade(upgradeTree(workspace), ['0.2.3'], {
      '@deepseek-ai/dsh@0.2.3': '"^4.1.0"',
    })
    expect(result.thrown?.message).toBe('[upgrade] workspace has custom overrides; merge probe pins explicitly instead of replacing them')
  })

  it('removes a previous probe override block before writing the new one', async () => {
    const workspace = WORKSPACE + '\n# BEGIN DSH probe overrides\noverrides:\n  old: 1\n# END DSH probe overrides\n'
    const tree = upgradeTree(workspace)
    const result = await runUpgrade(tree, ['0.2.3'], { '@deepseek-ai/dsh@0.2.3': '"^4.1.0"' })
    expect(result.thrown).toBeNull()
    const written = String(tree.readFile('pnpm-workspace.yaml'))
    expect(written).not.toContain('old: 1')
    expect(written.match(/# BEGIN DSH probe overrides/gu)).toHaveLength(1)
  })

  it('reports zero rewrites when the pin and cordis are already at the target', async () => {
    const tree = new VirtualFileSystem(REPO_ROOT)
    tree.addFile('package.json', JSON.stringify({
      name: 'workspace',
      private: true,
      devDependencies: { '@deepseek-ai/dsh': '0.2.3', '@deepseek-ai/cordis': '4.1.0' },
    }, null, 2) + '\n')
    tree.addFile('pnpm-workspace.yaml', WORKSPACE)
    const result = await runUpgrade(tree, ['0.2.3'], { '@deepseek-ai/dsh@0.2.3': '"^4.1.0"' })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[upgrade] devDependencies rewritten: 0')
    const manifest = JSON.parse(String(tree.readFile('package.json')))
    expect(manifest.devDependencies).toEqual({ '@deepseek-ai/dsh': '0.2.3', '@deepseek-ai/cordis': '4.1.0' })
  })

  it('fails loudly when the workspace manifest has no devDependencies', async () => {
    const tree = new VirtualFileSystem(REPO_ROOT)
    tree.addFile('package.json', JSON.stringify({ name: 'workspace', private: true }) + '\n')
    tree.addFile('pnpm-workspace.yaml', WORKSPACE)
    const result = await runUpgrade(tree, ['0.2.3'], { '@deepseek-ai/dsh@0.2.3': '"^4.1.0"' })
    expect(result.thrown).toBeInstanceOf(TypeError)
    expect(result.thrown?.message).toMatch(/Cannot set propert(?:y|ies) of undefined/u)
  })

  it('propagates a network failure from the npm metadata lookup', async () => {
    const result = await runUpgrade(upgradeTree(), ['0.2.3'], {
      '@deepseek-ai/dsh@0.2.3': new Error('network unreachable'),
    })
    expect(result.thrown?.message).toBe('network unreachable')
  })
})
