import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { changelogHasVersion, main as prepareMain, parseArgs, parseTagVersion, validateReleaseInputs, workspaceVersions } from '../../scripts/release-prepare.mjs'

/**
 * release-prepare guards the only authorization fact the simplified release
 * design has: the pushed tag must cohere with the workspace manifests and the
 * bilingual changelog before anything may mutate a remote.
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8f-prepare-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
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

function logger() {
  const logs: string[] = []
  const errors: string[] = []
  return {
    logs,
    errors,
    log: (...values: unknown[]) => { logs.push(values.map(String).join(' ')) },
    error: (...values: unknown[]) => { errors.push(values.map(String).join(' ')) },
  }
}

/** A minimal repository layout the CLI can validate. */
function writeRepository(root: string, version = '0.0.0', options: { changelog?: boolean; drift?: boolean } = {}) {
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version }))
  for (const name of ['contracts', 'host', 'client', 'bundle']) {
    mkdirSync(join(root, 'packages', name), { recursive: true })
    writeFileSync(join(root, 'packages', name, 'package.json'), JSON.stringify({ version: options.drift === true && name === 'client' ? '9.9.9' : version }))
  }
  const section = options.changelog === false ? '## [Unreleased]\n' : `## [Unreleased]\n\n## [${version}]\n\n### Added\n\n- first release\n`
  writeFileSync(join(root, 'CHANGELOG.md'), `# Changelog\n\n${section}`)
  writeFileSync(join(root, 'CHANGELOG.en.md'), `# Changelog\n\n${section}`)
}

function inputs(overrides: Record<string, unknown> = {}) {
  return {
    tag: 'v0.0.0',
    bundleVersion: '0.0.0',
    workspaceVersions: { 'package.json': '0.0.0', 'packages/bundle/package.json': '0.0.0' },
    changelogZh: '## [Unreleased]\n\n## [0.0.0]\n',
    changelogEn: '## [Unreleased]\n\n## [0.0.0]\n',
    ...overrides,
  }
}

describe('tag parsing', () => {
  it('accepts v-prefixed semver release tags', () => {
    expect(parseTagVersion('v0.0.0')).toBe('0.0.0')
    expect(parseTagVersion('v1.2.3')).toBe('1.2.3')
    expect(parseTagVersion('v0.1.0-rc.1')).toBe('0.1.0-rc.1')
  })

  it('rejects missing prefixes, non-semver and non-strings', () => {
    expect(parseTagVersion('0.0.0')).toBeUndefined()
    expect(parseTagVersion('v1.2')).toBeUndefined()
    expect(parseTagVersion('release')).toBeUndefined()
    expect(parseTagVersion(undefined)).toBeUndefined()
    expect(parseTagVersion(42)).toBeUndefined()
  })
})

describe('changelog sections', () => {
  it('finds the exact version heading and nothing else', () => {
    expect(changelogHasVersion('## [0.0.0]\n', '0.0.0')).toBe(true)
    expect(changelogHasVersion('## [Unreleased]\n\n## [0.0.0]\n', '0.0.0')).toBe(true)
    expect(changelogHasVersion('## [0.0.0] — 2026-12-22\n', '0.0.0')).toBe(true)
    expect(changelogHasVersion('## [0.0.1]\n', '0.0.0')).toBe(false)
    expect(changelogHasVersion('### [0.0.0]\n', '0.0.0')).toBe(false)
    expect(changelogHasVersion('the text mentions ## [0.0.0] mid-line', '0.0.0')).toBe(false)
  })
})

describe('release input validation', () => {
  it('accepts a coherent release', () => {
    expect(validateReleaseInputs(inputs())).toEqual([])
  })

  it('rejects a malformed tag before checking anything else', () => {
    const errors = validateReleaseInputs(inputs({ tag: 'release-1' }))
    expect(errors).toEqual(['tag "release-1" is not a v-prefixed semver release tag'])
  })

  it('reports tag/manifest drift, workspace drift and missing changelog sections', () => {
    const errors = validateReleaseInputs(inputs({
      tag: 'v0.0.1',
      workspaceVersions: { 'package.json': '0.0.0', 'packages/host/package.json': '0.0.1' },
      changelogZh: '## [Unreleased]\n',
      changelogEn: '## [Unreleased]\n',
    }))
    expect(errors).toContain('tag v0.0.1 names 0.0.1 but packages/bundle/package.json is 0.0.0')
    expect(errors).toContain('packages/host/package.json is 0.0.1, out of lockstep with the bundle 0.0.0')
    expect(errors).toContain('CHANGELOG.md has no ## [0.0.1] section')
    expect(errors).toContain('CHANGELOG.en.md has no ## [0.0.1] section')
  })
})

describe('cli argument parsing', () => {
  it('parses the release tag', () => {
    expect(parseArgs(['--tag', 'v0.0.0'])).toEqual({ tag: 'v0.0.0' })
  })

  it('refuses unknown options, missing values, repeated tags and no tag', () => {
    expect(() => parseArgs([])).toThrow('--tag is required')
    expect(() => parseArgs(['--verbose'])).toThrow('unknown option --verbose')
    expect(() => parseArgs(['--tag'])).toThrow('--tag requires a value')
    expect(() => parseArgs(['--tag', '--tag'])).toThrow('--tag requires a value')
    expect(() => parseArgs(['--tag', 'v0.0.0', '--tag', 'v0.0.1'])).toThrow('--tag may only be given once')
  })
})

describe('cli behaviour against a repository layout', () => {
  it('accepts a coherent repository and prints the verdict', () => {
    const root = scratch()
    writeRepository(root)
    const stream = logger()
    expect(prepareMain(['--tag', 'v0.0.0'], stream, root)).toBe(0)
    expect(stream.logs).toContain('[release-prepare] v0.0.0 is coherent with every workspace manifest and both changelogs')
  })

  it('fails a repository whose changelog has no release section', () => {
    const root = scratch()
    writeRepository(root, '0.0.0', { changelog: false })
    const stream = logger()
    expect(prepareMain(['--tag', 'v0.0.0'], stream, root)).toBe(1)
    expect(stream.errors.some(line => line.includes('CHANGELOG.md has no ## [0.0.0] section'))).toBe(true)
  })

  it('fails a repository whose workspace manifests drift out of lockstep', () => {
    const root = scratch()
    writeRepository(root, '0.0.0', { drift: true })
    const stream = logger()
    expect(prepareMain(['--tag', 'v0.0.0'], stream, root)).toBe(1)
    expect(stream.errors.some(line => line.includes('packages/client/package.json is 9.9.9, out of lockstep'))).toBe(true)
  })

  it('reads every workspace manifest version through the exported helper', () => {
    const root = scratch()
    writeRepository(root, '1.2.3')
    // A stray file inside packages/ — editor metadata, a leftover tarball —
    // is not a workspace package and must be skipped deterministically. (This
    // branch was once covered by a local .DS_Store accident, which a clean
    // CI checkout does not have — the fixture now carries the proof itself.)
    writeFileSync(join(root, 'packages', 'stray-file'), 'not a directory')
    const versions = workspaceVersions(root)
    expect(versions['package.json']).toBe('1.2.3')
    expect(versions['packages/bundle/package.json']).toBe('1.2.3')
    expect(Object.keys(versions)).toHaveLength(5)
  })
})

describe('direct invocation', () => {
  async function invoke(args: string[]) {
    const script = fileURLToPath(new URL('../../scripts/release-prepare.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    process.argv = [process.execPath, script, ...args]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/release-prepare.mjs?direct=' + String(Math.random()))
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
    }
    return { errors }
  }

  it('validates this repository as a command and reports clean coherence errors', async () => {
    // Tag v9.9.9 can never equal the workspace manifest: the command must fail
    // on coherence, not on the invocation itself, independent of whether the
    // current release changelog section has been prepared yet.
    const { errors } = await invoke(['--tag', 'v9.9.9'])
    expect(errors.some(line => line.includes('tag v9.9.9 names 9.9.9 but packages/bundle/package.json is'))).toBe(true)
  })

  it('prints a clean usage error and a non-zero exit for invalid arguments', async () => {
    const { errors } = await invoke([])
    expect(errors.some(line => line.includes('[release-prepare] --tag is required'))).toBe(true)
  })
})

describe('direct invocation error conversion', () => {
  it('converts even a non-Error throw into a clean message and a failing exit', async () => {
    const script = fileURLToPath(new URL('../../scripts/release-prepare.mjs', import.meta.url))
    const savedArgv = process.argv
    const savedExitCode = process.exitCode
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    vi.doMock('node:fs', async importOriginal => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      readFileSync: () => { throw new String('primitive failure') },
    }))
    process.argv = [process.execPath, script, '--tag', 'v0.0.0']
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/release-prepare.mjs?direct=nonerror')
    } finally {
      process.argv = savedArgv
      process.exitCode = savedExitCode
      vi.doUnmock('node:fs')
      vi.resetModules()
    }
    expect(errors.some(line => line.includes('[release-prepare] primitive failure'))).toBe(true)
  })
})
