import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Small engineering tooling: the shared assertion checker, the version/pin
 * helpers, the scratch cleanup policy, the generated-output cleaners, the
 * metadata copier, the release-list emitter and the bundle build orchestrator.
 *
 * Scripts that only run as a process still execute their whole body on import;
 * each case therefore imports a fresh instance with its filesystem or child
 * process view replaced by a recorded one, and asserts the observable outcome
 * (written bytes, executed command, exit code, operator-facing output).
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8e-eng-libs-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

interface Streams {
  logs: string[]
  errors: string[]
}

function captureStreams(): Streams {
  const logs: string[] = []
  const errors: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
    logs.push(values.map(value => String(value)).join(' '))
  })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
    errors.push(values.map(value => String(value)).join(' '))
  })
  return { logs, errors }
}

async function importFresh(path: string): Promise<unknown> {
  vi.resetModules()
  return import(/* @vite-ignore */ path + '?case=' + String(Math.random()))
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('node:fs')
  vi.doUnmock('node:fs/promises')
  vi.doUnmock('node:child_process')
  vi.resetModules()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

describe('shared smoke assertion checker', () => {
  async function checker(label = 'compose') {
    const streams = captureStreams()
    const module = await import('../../scripts/lib/check.mjs') as typeof import('../../scripts/lib/check.mjs')
    return { check: module.createChecker(label), streams }
  }

  it('counts a true assertion as passed and prints the zero-failure summary', async () => {
    const { check, streams } = await checker()
    check.ok(true, 'row mounted')
    expect(() => check.finish()).not.toThrow()
    expect(streams.logs.at(-1)).toBe('\n[smoke:compose] 1 passed, 0 failed, 0 skipped')
  })

  it('records a failed ok assertion and throws with the labelled failure list', async () => {
    const { check, streams } = await checker()
    check.ok('truthy', 'string is not the literal true')
    check.ok(false, 'row is missing', 'name=undefined')
    expect(() => check.finish()).toThrow('smoke:compose failed')
    expect(streams.errors.join('\n')).toContain('0 passed, 2 failed, 0 skipped')
    expect(streams.errors).toContain('  ✗ string is not the literal true')
    expect(streams.errors.some(line => line.includes('✗ row is missing'))).toBe(true)
  })

  it('compares JSON projections and shows the expected, actual and evidence on failure', async () => {
    const { check, streams } = await checker()
    check.equal({ a: [1, 2] }, { a: [1, 2] }, 'same projection')
    check.equal({ a: 1 }, { a: 2 }, 'different projection', { observed: 'row' })
    check.equal('x', 'y', 'different without evidence')
    expect(() => check.finish()).toThrow('smoke:compose failed')
    const output = streams.errors.join('\n')
    expect(output).toContain('expected {"a":2}')
    expect(output).toContain('actual   {"a":1}')
    expect(output).toContain('evidence {"observed":"row"}')
    expect(output).not.toContain('evidence undefined')
  })

  it('requires a string haystack containing the needle and prints the evidence line', async () => {
    const { check, streams } = await checker()
    check.contains('the row is mounted', 'mounted', 'substring present')
    check.contains('the row is mounted', 'absent', 'substring missing', { row: 'x' })
    check.contains(undefined as unknown as string, 'x', 'non-string haystack')
    expect(() => check.finish()).toThrow('smoke:compose failed')
    const output = streams.errors.join('\n')
    expect(output).toContain('missing "absent"')
    expect(output).toContain('evidence {"row":"x"}')
    expect(output).toContain('missing "x" in undefined')
  })

  it('reports skipped assertions separately and still passes when nothing failed', async () => {
    const { check, streams } = await checker('packed')
    check.skip('nested sandbox unavailable')
    check.skip('platform window server absent')
    expect(() => check.finish()).not.toThrow()
    expect(streams.logs).toContain('\n[smoke:packed] 2 assertion(s) skipped in this environment:')
    expect(streams.logs).toContain('  - nested sandbox unavailable')
    expect(streams.logs.at(-1)).toBe('\n[smoke:packed] 0 passed, 0 failed, 2 skipped')
  })

  it('prints the failure count with skips in the same summary line', async () => {
    const { check, streams } = await checker('packed')
    check.skip('one environment assertion')
    check.ok(false, 'hard failure')
    expect(() => check.finish()).toThrow('smoke:packed failed')
    expect(streams.errors).toContain('\n[smoke:packed] 0 passed, 1 failed, 1 skipped')
  })
})

describe('cordis pin extraction', () => {
  it('accepts one exact, caret or tilde version including prereleases', async () => {
    const { cordisPin } = await import('../../scripts/lib/cordis-pin.mjs')
    expect(cordisPin('4.1.0')).toBe('4.1.0')
    expect(cordisPin('^4.0.3')).toBe('4.0.3')
    expect(cordisPin('~4.1.0-rc.2')).toBe('4.1.0-rc.2')
  })

  it('refuses compound ranges and non-string input', async () => {
    const { cordisPin } = await import('../../scripts/lib/cordis-pin.mjs')
    for (const range of ['>=4.0.0', '4.0.0 || 4.1.0', 'workspace:*', '', undefined, 4]) {
      expect(() => cordisPin(range)).toThrow(/is not a single exact, caret or tilde version/)
    }
  })
})

describe('npm invocation', () => {
  it('runs the npm shim directly on POSIX platforms', async () => {
    const { npmInvocation } = await import('../../scripts/lib/npm-cli.mjs')
    expect(npmInvocation(['install'], 'darwin', '/usr/local/bin/node')).toEqual({ file: 'npm', args: ['install'] })
    expect(npmInvocation(['install'], 'linux', '/usr/bin/node')).toEqual({ file: 'npm', args: ['install'] })
  })

  it('runs the npm CLI script through node on Windows, where npm.cmd is not executable', async () => {
    const { npmInvocation } = await import('../../scripts/lib/npm-cli.mjs')
    const invocation = npmInvocation(['view', 'x'], 'win32', 'C:\\Program Files\\nodejs\\node.exe')
    expect(invocation.file).toBe('C:\\Program Files\\nodejs\\node.exe')
    expect(invocation.args).toEqual(['C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js', 'view', 'x'])
  })

  it('captures the stdout of a real npm invocation resolved from PATH', async () => {
    if (process.platform === 'win32') {
      vi.doMock('node:child_process', async importOriginal => {
        const actual = await importOriginal<typeof import('node:child_process')>()
        return {
          ...actual,
          execFileSync: (file: string, args: string[] | undefined, options: unknown) => {
            if (args?.[0] !== undefined && String(args[0]).replace(/\\/g, '/').endsWith('npm-cli.js')) {
              return 'npm-output:' + args.slice(1).join(' ')
            }
            return actual.execFileSync(file, args ?? [], options as never)
          },
        }
      })
      try {
        const { npmOutput } = await importFresh('../../scripts/lib/npm-cli.mjs')
        expect(npmOutput(['--version'])).toBe('npm-output:--version')
      } finally {
        vi.doUnmock('node:child_process')
      }
      return
    }
    const directory = scratch()
    const shim = join(directory, 'npm')
    writeFileSync(shim, '#!/bin/sh\nprintf "%s" "npm-output:$*"\n')
    chmodSync(shim, 0o755)
    const savedPath = process.env.PATH
    process.env.PATH = directory + ':' + (savedPath ?? '')
    try {
      const { npmOutput } = await import('../../scripts/lib/npm-cli.mjs')
      expect(npmOutput(['--version'])).toBe('npm-output:--version')
    } finally {
      process.env.PATH = savedPath
    }
  })
})

describe('scratch tree cleanup', () => {
  it('removes a real scratch tree', async () => {
    const { removeScratchTree } = await import('../../scripts/lib/smoke-cleanup.mjs')
    const root = join(scratch(), 'home')
    mkdirSync(join(root, 'profiles', 'p'), { recursive: true })
    writeFileSync(join(root, 'profiles', 'p', 'package.json'), '{}')
    await removeScratchTree(root)
    expect(() => readFileSync(join(root, 'profiles', 'p', 'package.json'))).toThrow()
  })

  it('retries the whole removal for a transient Windows-style lock and then succeeds', async () => {
    const failures = [Object.assign(new Error('busy'), { code: 'EBUSY' }), Object.assign(new Error('eperm'), { code: 'EPERM' })]
    const rm = vi.fn(async () => {
      const failure = failures.shift()
      if (failure !== undefined) throw failure
    })
    vi.doMock('node:fs/promises', async importOriginal => ({ ...await importOriginal<typeof import('node:fs/promises')>(), rm }))
    const { removeScratchTree } = await importFresh('../../scripts/lib/smoke-cleanup.mjs') as typeof import('../../scripts/lib/smoke-cleanup.mjs')
    await removeScratchTree('/scratch/home')
    expect(rm).toHaveBeenCalledTimes(3)
    expect(rm.mock.calls[0]?.[1]).toEqual({ recursive: true, force: true, maxRetries: 0 })
  })

  it('fails promptly with the original path and cause for a non-retryable error', async () => {
    const failure = Object.assign(new Error('denied'), { code: 'EISDIR' })
    vi.doMock('node:fs/promises', async importOriginal => ({
      ...await importOriginal<typeof import('node:fs/promises')>(),
      rm: async () => { throw failure },
    }))
    const { removeScratchTree } = await importFresh('../../scripts/lib/smoke-cleanup.mjs') as typeof import('../../scripts/lib/smoke-cleanup.mjs')
    const error = await removeScratchTree('/scratch/home').then(() => null, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('scratch cleanup failed for /scratch/home: denied')
    expect((error as Error).cause).toBe(failure)
  })

  it('fails when a retryable lock persists past the retry budget', async () => {
    const rm = vi.fn(async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) })
    vi.doMock('node:fs/promises', async importOriginal => ({ ...await importOriginal<typeof import('node:fs/promises')>(), rm }))
    const { removeScratchTree } = await importFresh('../../scripts/lib/smoke-cleanup.mjs') as typeof import('../../scripts/lib/smoke-cleanup.mjs')
    const error = await removeScratchTree('/scratch/home').then(() => null, (reason: unknown) => reason)
    expect((error as Error).message).toBe('scratch cleanup failed for /scratch/home: busy')
    expect(rm).toHaveBeenCalledTimes(4)
  })

  it('fails promptly when the filesystem error carries no code', async () => {
    vi.doMock('node:fs/promises', async importOriginal => ({
      ...await importOriginal<typeof import('node:fs/promises')>(),
      rm: async () => { throw new Error('unknown') },
    }))
    const { removeScratchTree } = await importFresh('../../scripts/lib/smoke-cleanup.mjs') as typeof import('../../scripts/lib/smoke-cleanup.mjs')
    await expect(removeScratchTree('/scratch/home')).rejects.toThrow('scratch cleanup failed for /scratch/home: unknown')
  })

  it('defers a packed-smoke home to its parent, and otherwise removes it', async () => {
    const { removeBehaviorHome } = await import('../../scripts/lib/smoke-cleanup.mjs')
    const streams = captureStreams()
    const root = join(scratch(), 'home')
    mkdirSync(root, { recursive: true })
    await removeBehaviorHome(root, true)
    expect(streams.logs.join('\n')).toContain('deferred scratch home cleanup to parent after exit: ' + root)
    expect(existsSync(root)).toBe(true)
    await removeBehaviorHome(root)
    expect(existsSync(root)).toBe(false)
  })
})

describe('generated output cleaners', () => {
  it('removes every generated directory before a build', async () => {
    const removed: string[] = []
    vi.doMock('node:fs', async importOriginal => ({
      ...await importOriginal<typeof import('node:fs')>(),
      rmSync: (target: URL) => { removed.push(target.href) },
    }))
    const streams = captureStreams()
    await importFresh('../../scripts/clean-artifacts.mjs')
    expect(removed.map(href => new URL(href).pathname)).toEqual([
      expect.stringMatching(/\/packages\/contracts\/dist\/$/),
      expect.stringMatching(/\/packages\/host\/dist\/$/),
      expect.stringMatching(/\/packages\/client\/dist\/$/),
      expect.stringMatching(/\/packages\/bundle\/lib\/$/),
    ])
    expect(streams.logs).toEqual([
      '[clean-artifacts] removed packages/contracts/dist',
      '[clean-artifacts] removed packages/host/dist',
      '[clean-artifacts] removed packages/client/dist',
      '[clean-artifacts] removed packages/bundle/lib',
    ])
  })

  it('removes only JavaScript artifacts from lib/ and keeps declarations and directories', async () => {
    const removed: string[] = []
    const entries = [
      { name: 'index.js', isFile: () => true },
      { name: 'chunk-abc.js.map', isFile: () => true },
      { name: 'index.d.ts', isFile: () => false },
      { name: 'types', isFile: () => false },
      { name: '../../escape.js', isFile: () => true },
    ]
    vi.doMock('node:fs', async importOriginal => ({
      ...await importOriginal<typeof import('node:fs')>(),
      existsSync: () => true,
      readdirSync: () => entries,
      rmSync: (target: string) => { removed.push(target) },
    }))
    const streams = captureStreams()
    await importFresh('../../scripts/clean-lib.mjs')
    expect(removed).toHaveLength(3)
    expect(removed[0]).toMatch(/[\\/]lib[\\/]index\.js$/)
    expect(removed[1]).toMatch(/[\\/]lib[\\/]chunk-abc\.js\.map$/)
    expect(streams.logs).toEqual(['[clean-lib] removed 3 JavaScript artifact(s); lib/types/ is left alone'])
  })

  it('reports zero removals when lib/ does not exist', async () => {
    vi.doMock('node:fs', async importOriginal => ({ ...await importOriginal<typeof import('node:fs')>(), existsSync: () => false }))
    const streams = captureStreams()
    await importFresh('../../scripts/clean-lib.mjs')
    expect(streams.logs).toEqual(['[clean-lib] removed 0 JavaScript artifact(s); lib/types/ is left alone'])
  })

  it('removes the whole published bundle lib/ directory', async () => {
    const removed: string[] = []
    vi.doMock('node:fs', async importOriginal => ({
      ...await importOriginal<typeof import('node:fs')>(),
      rmSync: (target: string) => { removed.push(target) },
    }))
    const streams = captureStreams()
    await importFresh('../../scripts/clean-bundle-lib.mjs')
    expect(removed).toHaveLength(1)
    expect(removed[0]).toMatch(/[\\/]packages[\\/]bundle[\\/]lib[\\/]?$/)
    expect(streams.logs[0]).toBe('[clean-bundle-lib] removed ' + removed[0])
  })
})

describe('bundle metadata copy', () => {
  const linkFixture = [
    '[docs](./docs/README.md)',
    '[agents](./AGENTS.md)',
    '[patch](./packages/bundle/cordis.patch.yml)',
    '[bundle](./packages/bundle)',
    '[pkg](./packages/host/src/index.ts)',
    '[changelog](./CHANGELOG.md)',
  ].join('\n')

  function mockRepositoryFixture(repository: unknown, files: Record<string, string | Buffer>) {
    vi.doMock('node:fs', async importOriginal => {
      const real = await importOriginal<typeof import('node:fs')>()
      return {
        ...real,
        readFileSync: (path: string | URL) => {
          const key = String(path).replace(/\\/g, '/')
          for (const [suffix, content] of Object.entries(files)) if (key.endsWith(suffix)) return content
          throw Object.assign(new Error('ENOENT: ' + key), { code: 'ENOENT' })
        },
        writeFileSync: (path: string | URL, content: string | Buffer) => {
          writes.push([String(path), content])
        },
      }
    })
    const writes: Array<[string, string | Buffer]> = []
    return writes
  }

  it('rewrites repository-only links to GitHub and copies the canonical files', async () => {
    const writes = mockRepositoryFixture({ repository: { url: 'git+https://github.com/cherrchen/dsh-fusion-mode.git' } }, {
      'packages/bundle/package.json': JSON.stringify({ repository: { url: 'git+https://github.com/cherrchen/dsh-fusion-mode.git' } }),
      'README.md': linkFixture,
      'README.en.md': linkFixture,
      'CHANGELOG.md': linkFixture,
      'CHANGELOG.en.md': linkFixture,
      'LICENSE': 'MIT\n',
    })
    const streams = captureStreams()
    await importFresh('../../scripts/sync-bundle-metadata.mjs')
    const base = 'https://github.com/cherrchen/dsh-fusion-mode'
    const written = new Map(writes.map(([path, content]) => [path.split(/[\\/]/).pop(), String(content)]))
    expect(written.get('README.md')).toContain(`[docs](${base}/blob/main/docs/README.md)`)
    expect(written.get('README.md')).toContain(`[agents](${base}/blob/main/AGENTS.md)`)
    expect(written.get('README.md')).toContain(`[patch](${base}/blob/main/packages/bundle/cordis.patch.yml)`)
    expect(written.get('README.md')).toContain(`[bundle](${base}/tree/main/packages/bundle)`)
    expect(written.get('README.md')).toContain(`[pkg](${base}/tree/main/packages/host/src/index.ts)`)
    expect(written.get('README.md')).toContain('[changelog](./CHANGELOG.md)')
    expect(written.get('LICENSE')).toBe('MIT\n')
    expect(streams.logs).toEqual(['[bundle-meta] README.md', '[bundle-meta] README.en.md', '[bundle-meta] CHANGELOG.md', '[bundle-meta] CHANGELOG.en.md', '[bundle-meta] LICENSE'])
    expect(writes).toHaveLength(5)
  })

  it('treats a manifest without a repository field as a GitHub violation', async () => {
    mockRepositoryFixture({}, { 'packages/bundle/package.json': JSON.stringify({ name: 'dsh-fusion-mode' }) })
    await expect(importFresh('../../scripts/sync-bundle-metadata.mjs')).rejects.toThrow('packages/bundle repository.url must point at GitHub')
  })

  it('refuses a repository url that is not on GitHub', async () => {
    mockRepositoryFixture({}, { 'packages/bundle/package.json': JSON.stringify({ repository: { url: 'git+https://gitlab.com/x/y.git' } }) })
    await expect(importFresh('../../scripts/sync-bundle-metadata.mjs')).rejects.toThrow('must point at GitHub')
  })
})

describe('release list emission', () => {
  const contractPath = 'packages/host/src/compat/dsh-version.ts'

  function mockContract(source: string) {
    vi.doMock('node:fs', async importOriginal => ({
      ...await importOriginal<typeof import('node:fs')>(),
      readFileSync: (path: string | URL) => {
        if (String(path).replace(/\\/g, '/').endsWith(contractPath)) return source
        throw new Error('unexpected read ' + String(path))
      },
    }))
  }

  it('prints the allowlist from the canonical contract without a build', async () => {
    mockContract("export const SUPPORTED_DSH_RELEASES = ['0.2.2-rc.5'] as const\n")
    const streams = captureStreams()
    await importFresh('../../scripts/list-dsh-releases.mjs')
    expect(streams.logs).toEqual(['["0.2.2-rc.5"]'])
  })

  it('refuses a contract whose allowlist is no longer an array literal', async () => {
    mockContract('export const SUPPORTED_DSH_RELEASES = buildList()\n')
    await expect(importFresh('../../scripts/list-dsh-releases.mjs')).rejects.toThrow('SUPPORTED_DSH_RELEASES must remain an array literal')
  })

  it('refuses an empty, duplicated or non-exact allowlist', async () => {
    mockContract('export const SUPPORTED_DSH_RELEASES = []\n')
    await expect(importFresh('../../scripts/list-dsh-releases.mjs')).rejects.toThrow('needs unique exact versions')
    mockContract("export const SUPPORTED_DSH_RELEASES = ['0.2.2-rc.5', '0.2.2-rc.5']\n")
    await expect(importFresh('../../scripts/list-dsh-releases.mjs')).rejects.toThrow('needs unique exact versions')
    mockContract("export const SUPPORTED_DSH_RELEASES = ['0.2.2', 'latest']\n")
    await expect(importFresh('../../scripts/list-dsh-releases.mjs')).rejects.toThrow('needs unique exact versions')
  })
})

describe('bundle build orchestration', () => {
  interface SpawnCall {
    command: string
    args: string[]
    options: { cwd: string; stdio: string; env: Record<string, string | undefined> }
  }

  function mockPhases(results: Array<{ status: number | null; signal?: string | null }>) {
    const calls: SpawnCall[] = []
    let index = 0
    vi.doMock('node:child_process', () => ({
      spawnSync: (command: string, args: string[], options: SpawnCall['options']) => {
        calls.push({ command, args: [...args], options })
        const result = results[Math.min(index, results.length - 1)]!
        index += 1
        return { status: result.status, signal: result.signal ?? null }
      },
    }))
    return calls
  }

  it('runs the four build phases serially with the shared heap budget', async () => {
    const savedHeap = process.env.DSH_FUSION_BUILD_HEAP_MB
    delete process.env.DSH_FUSION_BUILD_HEAP_MB
    const calls = mockPhases([{ status: 0 }, { status: 0 }, { status: 0 }, { status: 0 }])
    const streams = captureStreams()
    try {
      await importFresh('../../scripts/build-bundle.mjs')
    } finally {
      if (savedHeap === undefined) delete process.env.DSH_FUSION_BUILD_HEAP_MB
      else process.env.DSH_FUSION_BUILD_HEAP_MB = savedHeap
    }
    expect(calls).toHaveLength(4)
    expect(calls[0]?.args[0]).toMatch(/scripts[\\/]clean-bundle-lib\.mjs$/)
    expect(calls[1]?.args[0]).toMatch(/node_modules[\\/]tsdown[\\/]dist[\\/]run\.mjs$/)
    expect(calls[1]?.options.env.DSH_BUNDLE_FACE).toBe('host')
    expect(calls[2]?.options.env.DSH_BUNDLE_FACE).toBe('client')
    expect(calls[3]?.args[0]).toMatch(/scripts[\\/]assemble-declarations\.mjs$/)
    for (const call of calls) expect(call.options.env.NODE_OPTIONS).toBe('--max-old-space-size=1536')
    expect(streams.logs.some(line => line.startsWith('[build-bundle] complete ms=') && line.endsWith(' heapMB=1536'))).toBe(true)
  })

  it('honours DSH_FUSION_BUILD_HEAP_MB and stops before the next phase on failure', async () => {
    const savedHeap = process.env.DSH_FUSION_BUILD_HEAP_MB
    process.env.DSH_FUSION_BUILD_HEAP_MB = '512'
    const calls = mockPhases([{ status: 0 }, { status: 7 }])
    const streams = captureStreams()
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
    try {
      const error = await importFresh('../../scripts/build-bundle.mjs').then(() => null, (reason: unknown) => reason)
      expect((error as Error).message).toBe('EXIT:7')
    } finally {
      if (savedHeap === undefined) delete process.env.DSH_FUSION_BUILD_HEAP_MB
      else process.env.DSH_FUSION_BUILD_HEAP_MB = savedHeap
    }
    expect(calls).toHaveLength(2)
    expect(calls[1]?.options.env.NODE_OPTIONS).toBe('--max-old-space-size=512')
    expect(exit).toHaveBeenCalledWith(7)
    expect(streams.errors.join('\n')).toContain('[build-bundle] phase js-host failed; stopping before the next phase')
  })

  it('reports a signal-killed phase as a signal and exits 1 without a status', async () => {
    const calls = mockPhases([{ status: null, signal: 'SIGKILL' }])
    const streams = captureStreams()
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
    const error = await importFresh('../../scripts/build-bundle.mjs').then(() => null, (reason: unknown) => reason)
    expect((error as Error).message).toBe('EXIT:1')
    expect(calls).toHaveLength(1)
    expect(streams.logs[0]).toContain('phase=clean ms=')
    expect(streams.logs[0]).toContain('exit=signal:SIGKILL')
  })
})
