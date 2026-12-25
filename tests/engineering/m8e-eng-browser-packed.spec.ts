/**
 * Coverage for the packed-artifact helpers: a real temporary tarball is parsed
 * by the production tarball reader, while the release pack and the real
 * `dsh plugin add` install boundary are isolated as injected commands.
 *
 * @module tests/engineering/m8e-eng-browser-packed
 */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  pack: null as { dir: string; tarball: string } | null,
  installCode: 0,
  installCalls: [] as Array<[string, string, string]>,
}))

vi.mock('../../scripts/check-pack.mjs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../scripts/check-pack.mjs')>()
  return {
    ...actual,
    packTarball: () => {
      if (state.pack === null) throw new Error('no packed fixture was staged')
      return state.pack
    },
  }
})

vi.mock('../../scripts/lib/dsh-runtime.mjs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../scripts/lib/dsh-runtime.mjs')>()
  return {
    ...actual,
    installPluginProfile: async (profile: string, home: string, source: string) => {
      state.installCalls.push([profile, home, source])
      return state.installCode
    },
  }
})

import {
  findFusionDatabase,
  installedPatch,
  installedPluginLocation,
  installPackedPlugin,
  tarballSummary,
} from '../../scripts/e2e/packed.mjs'

const dirs: string[] = []

beforeEach(() => {
  state.installCode = 0
  state.installCalls.length = 0
  state.pack = null
})

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Create one isolated directory that is removed after the test. */
function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix + '-'))
  dirs.push(dir)
  return dir
}

/** Build a real gzipped npm-style tarball with a known member set. */
function stageTarball(): { home: string; tarball: string; members: string[] } {
  const root = makeDir('packed-fixture')
  const source = join(root, 'source')
  const packageDir = join(source, 'package')
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name: 'dsh-fusion-preset', version: '0.0.0-test' }))
  writeFileSync(join(packageDir, 'cordis.patch.yml'), '- id: approval\n  config:\n    policy: ask\n')
  mkdirSync(join(packageDir, 'dist'))
  writeFileSync(join(packageDir, 'dist', 'index.js'), 'export default 1\n')
  const tarball = join(root, 'dsh-fusion-preset-0.0.0-test.tgz')
  const purityFlags = process.platform === 'darwin' ? ['--no-mac-metadata', '--no-xattrs'] : []
  // The archive path stays cwd-relative on purpose: bsdtar parses a `C:` prefix
  // in the -f argument as an rmt remote-file spec on win32, and the available
  // tar flavour (inbox bsdtar, Git's GNU tar) differs across machines, so no
  // absolute output path or flavour-specific flag is ever handed over.
  execFileSync('tar', [...purityFlags, '-czf', 'dsh-fusion-preset-0.0.0-test.tgz', '-C', source, 'package'], { stdio: 'ignore', cwd: root, env: { ...process.env, COPYFILE_DISABLE: '1' } })
  return { home: join(root, 'home'), tarball, members: ['package/cordis.patch.yml', 'package/dist/index.js', 'package/package.json'] }
}

describe('installPackedPlugin', () => {
  it('packs, hashes and installs the real temporary tarball through the injected profile command', async () => {
    const fixture = stageTarball()
    state.pack = { dir: join(fixture.home, '..'), tarball: fixture.tarball }
    const packed = await installPackedPlugin({ profile: 'web', home: fixture.home, evidence: join(fixture.home, 'evidence') })
    const bytes = readFileSync(fixture.tarball)
    expect(packed).toMatchObject({
      dir: state.pack.dir,
      tarball: fixture.tarball,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
      code: 0,
    })
    expect(packed.members).toEqual(expect.arrayContaining(fixture.members))
    expect(packed.members).toEqual([...packed.members].sort())
    expect(state.installCalls).toEqual([['web', fixture.home, fixture.tarball]])
  })

  it('returns a non-zero install result without hiding it', async () => {
    const fixture = stageTarball()
    state.pack = { dir: join(fixture.home, '..'), tarball: fixture.tarball }
    state.installCode = 7
    const packed = await installPackedPlugin({ profile: 'web', home: fixture.home, evidence: fixture.home })
    expect(packed.code).toBe(7)
  })
})

describe('findFusionDatabase', () => {
  it('prefers the direct profile path when it exists', () => {
    const home = makeDir('packed-home')
    const direct = join(home, 'fusion-mode', 'web', 'state.sqlite')
    mkdirSync(join(home, 'fusion-mode', 'web'), { recursive: true })
    writeFileSync(direct, '')
    expect(findFusionDatabase(home, 'web')).toBe(direct)
  })

  it('returns the direct default when the fusion root or the database is absent', () => {
    const home = makeDir('packed-home')
    const direct = join(home, 'fusion-mode', 'web', 'state.sqlite')
    expect(findFusionDatabase(home, 'web')).toBe(direct)
    mkdirSync(join(home, 'fusion-mode', 'other'), { recursive: true })
    expect(findFusionDatabase(home, 'web')).toBe(direct)
  })

  it('finds a profile-private database under another profile directory', () => {
    const home = makeDir('packed-home')
    const other = join(home, 'fusion-mode', 'other', 'state.sqlite')
    mkdirSync(join(home, 'fusion-mode', 'other'), { recursive: true })
    writeFileSync(other, '')
    expect(findFusionDatabase(home, 'web')).toBe(other)
  })
})

describe('installed plugin inspection', () => {
  it('reports a missing installed plugin directory', () => {
    const home = makeDir('packed-home')
    const repo = makeDir('packed-repo')
    expect(installedPluginLocation(home, 'web', repo)).toEqual({
      directory: join(home, 'profiles', 'web', 'node_modules', 'dsh-fusion-preset'),
      real: null,
      outsideRepo: false,
    })
    expect(installedPatch(home, 'web')).toBe('')
  })

  it('resolves an installed plugin outside the checkout', () => {
    const home = makeDir('packed-home')
    const repo = makeDir('packed-repo')
    const installed = join(home, 'profiles', 'web', 'node_modules', 'dsh-fusion-preset')
    mkdirSync(installed, { recursive: true })
    writeFileSync(join(installed, 'cordis.patch.yml'), '- id: approval\n')
    const location = installedPluginLocation(home, 'web', repo)
    expect(location.real).not.toBeNull()
    expect(location.outsideRepo).toBe(true)
    expect(installedPatch(home, 'web')).toBe('- id: approval\n')
  })

  it('refuses to claim a plugin directory inside the checkout', () => {
    const repo = makeDir('packed-repo')
    const installed = join(repo, 'profiles', 'web', 'node_modules', 'dsh-fusion-preset')
    mkdirSync(installed, { recursive: true })
    const location = installedPluginLocation(repo, 'web', repo)
    expect(location.real).not.toBeNull()
    expect(location.outsideRepo).toBe(false)
  })
})

describe('tarballSummary', () => {
  it('summarises only the evidence-relevant identity fields', () => {
    expect(tarballSummary({
      dir: '/tmp/x',
      tarball: '/tmp/x/a.tgz',
      sha256: 'abc',
      bytes: 123,
      members: ['package/a', 'package/b'],
      code: 0,
    })).toEqual({ file: '/tmp/x/a.tgz', sha256: 'abc', bytes: 123, members: 2 })
  })
})
