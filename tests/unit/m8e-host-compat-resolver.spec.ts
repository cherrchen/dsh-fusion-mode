/**
 * The DSH compat resolver on crafted installations.
 *
 * The production gate resolves real packages, so the fallback anchors — a
 * workspace without a bundle manifest, a malformed manifest, a private copy
 * inside this package's own root, a host installation that does not contain the
 * package — never execute there. Each test builds the exact package tree or
 * require surface that selects one arm and asserts the fail-closed answer:
 * a private copy is absent, an unreachable package is absent, and only a copy
 * the composition could mount testifies with its version.
 *
 * @module tests/unit/m8e-host-compat-resolver
 */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CORE_PACKAGES,
  HOST_SERVICE_PACKAGES,
  SUPPORTED_DSH_RELEASES,
  hostAnchorRequire,
  judgeReleaseSet,
  pluginRootAt,
  resolveInstalledVersion,
  resolvePackageJson,
  versionOfManifest,
} from '../../packages/host/src/compat/dsh-version.ts'

const created: string[] = []

/** Create one temporary package tree. */
function tree(): string {
  // createRequire resolves the real path, so the crafted tree must be
  // identified by that same path for the inside-root comparison.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'm8e-compat-resolver-')))
  created.push(root)
  return root
}

afterEach(() => {
  for (const root of created.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Write one JSON document. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value), 'utf8')
}

/** A require surface that resolves exactly the mapped specifiers. */
function requireMap(entries: Record<string, string>): NodeRequire {
  return {
    resolve: (specifier: string) => {
      const hit = entries[specifier]
      if (hit === undefined) throw new Error('MODULE_NOT_FOUND ' + specifier)
      return hit
    },
  } as unknown as NodeRequire
}

/** The `node_modules` directory of one package below a parent directory. */
function packageDir(parent: string, packageName: string): string {
  return join(parent, 'node_modules', ...packageName.split('/'))
}

describe('manifest primitives', () => {
  it('reads a declared version and treats an unversioned or unreadable manifest as absent', () => {
    const root = tree()
    writeJson(join(root, 'string.json'), { version: '0.2.2-rc.5' })
    writeJson(join(root, 'numeric.json'), { version: 7 })
    writeFileSync(join(root, 'broken.json'), '{not json', 'utf8')
    expect(versionOfManifest(join(root, 'string.json'))).toBe('0.2.2-rc.5')
    expect(versionOfManifest(join(root, 'numeric.json'))).toBeUndefined()
    expect(versionOfManifest(join(root, 'broken.json'))).toBeUndefined()
    expect(versionOfManifest(join(root, 'missing.json'))).toBeUndefined()
  })

  it('resolves one manifest path and reports an unreachable package as absent', () => {
    expect(resolvePackageJson(requireMap({ 'pkg/package.json': '/install/pkg/package.json' }), 'pkg')).toBe('/install/pkg/package.json')
    expect(resolvePackageJson(requireMap({}), 'pkg')).toBeUndefined()
  })

  it('roots the host anchor at the resolved dsh manifest', () => {
    const root = tree()
    writeJson(join(root, 'package.json'), { name: '@deepseek-ai/dsh' })
    const anchor = hostAnchorRequire(requireMap({ '@deepseek-ai/dsh/package.json': join(root, 'package.json') }))
    expect(typeof anchor).toBe('function')
    expect(hostAnchorRequire(requireMap({}))).toBeUndefined()
  })
})

describe('plugin root resolution', () => {
  it('stops at the workspace root that carries this bundle', () => {
    const root = tree()
    mkdirSync(join(root, 'packages', 'bundle'), { recursive: true })
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n', 'utf8')
    writeJson(join(root, 'packages', 'bundle', 'package.json'), { name: 'dsh-fusion-preset' })
    const moduleDir = join(root, 'packages', 'host', 'src', 'compat')
    mkdirSync(moduleDir, { recursive: true })
    expect(pluginRootAt(requireMap({}), moduleDir)).toBe(root)
  })

  it('falls back to the installed bundle root when the workspace carries no bundle', () => {
    const root = tree()
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n', 'utf8')
    const moduleDir = join(root, 'src')
    mkdirSync(moduleDir, { recursive: true })
    const installed = join(root, 'vendor', 'dsh-fusion-preset')
    expect(pluginRootAt(requireMap({ 'dsh-fusion-preset/package.json': join(installed, 'package.json') }), moduleDir)).toBe(installed)
  })

  it('keeps walking when the workspace bundle belongs to another package or is malformed', () => {
    for (const manifest of [JSON.stringify({ name: 'another-plugin' }), '{broken']) {
      const root = tree()
      mkdirSync(join(root, 'packages', 'bundle'), { recursive: true })
      writeFileSync(join(root, 'pnpm-workspace.yaml'), '', 'utf8')
      writeFileSync(join(root, 'packages', 'bundle', 'package.json'), manifest, 'utf8')
      const installed = join(root, 'installed')
      expect(pluginRootAt(requireMap({ 'dsh-fusion-preset/package.json': join(installed, 'package.json') }), join(root, 'nested'))).toBe(installed)
    }
  })

  it('walks up to a package.json that carries this package name', () => {
    const root = tree()
    const moduleDir = join(root, 'checkout', 'src')
    mkdirSync(moduleDir, { recursive: true })
    writeJson(join(root, 'checkout', 'package.json'), { name: 'dsh-fusion-preset' })
    expect(pluginRootAt(requireMap({}), moduleDir)).toBe(join(root, 'checkout'))
  })

  it('skips a broken manifest while walking to the real root', () => {
    const root = tree()
    const moduleDir = join(root, 'inner')
    mkdirSync(moduleDir, { recursive: true })
    writeFileSync(join(moduleDir, 'package.json'), '{broken', 'utf8')
    writeJson(join(root, 'package.json'), { name: 'dsh-fusion-preset' })
    expect(pluginRootAt(requireMap({}), moduleDir)).toBe(root)
  })

  it('reports no root when no anchor names this package', () => {
    const root = tree()
    const moduleDir = join(root, 'orphan')
    mkdirSync(moduleDir, { recursive: true })
    writeJson(join(moduleDir, 'package.json'), { name: 'another-package' })
    expect(pluginRootAt(requireMap({}), moduleDir)).toBeUndefined()
  })
})

describe('host-service version resolution', () => {
  const packageName = HOST_SERVICE_PACKAGES[0]!
  const selfSpecifier = packageName + '/package.json'

  it('reads a self-resolved copy outside the private root', () => {
    const root = tree()
    const hit = join(packageDir(root, packageName), 'package.json')
    mkdirSync(packageDir(root, packageName), { recursive: true })
    writeJson(hit, { name: packageName, version: '0.2.2-rc.5' })
    expect(resolveInstalledVersion(packageName, requireMap({ [selfSpecifier]: hit }), join(root, 'private-root'))).toBe('0.2.2-rc.5')
  })

  it('reads the host copy the composition mounts outside the private root', () => {
    const root = tree()
    const hostDir = packageDir(root, packageName)
    mkdirSync(hostDir, { recursive: true })
    writeJson(join(hostDir, 'package.json'), { name: packageName, version: '0.2.2-rc.5' })
    writeJson(join(root, 'package.json'), { name: '@deepseek-ai/dsh' })
    const require = requireMap({
      [selfSpecifier]: join('/private', 'root', 'node_modules', ...packageName.split('/'), 'package.json'),
      '@deepseek-ai/dsh/package.json': join(root, 'package.json'),
    })
    expect(resolveInstalledVersion(packageName, require, join('/private', 'root'))).toBe('0.2.2-rc.5')
  })

  it('reports a private copy inside this package root as absent', () => {
    const root = tree()
    const privateHit = join(packageDir(root, packageName), 'package.json')
    mkdirSync(packageDir(root, packageName), { recursive: true })
    writeJson(privateHit, { name: packageName, version: '0.2.2-rc.5' })
    writeJson(join(root, 'package.json'), { name: '@deepseek-ai/dsh' })
    const require = requireMap({
      [selfSpecifier]: privateHit,
      '@deepseek-ai/dsh/package.json': join(root, 'package.json'),
    })
    expect(resolveInstalledVersion(packageName, require, root)).toBeUndefined()
  })

  it('reports absent when only a private self copy exists and the host anchor is unreachable', () => {
    const require = requireMap({ [selfSpecifier]: join('/private', 'root', 'node_modules', ...packageName.split('/'), 'package.json') })
    expect(resolveInstalledVersion(packageName, require, '/private/root')).toBeUndefined()
  })

  it('reports absent when the host installation does not contain the package', () => {
    const root = tree()
    writeJson(join(root, 'package.json'), { name: '@deepseek-ai/dsh' })
    const require = requireMap({ '@deepseek-ai/dsh/package.json': join(root, 'package.json') })
    expect(resolveInstalledVersion(packageName, require, '/private/root')).toBeUndefined()
  })
})

describe('core package version resolution', () => {
  it('reads the resolved version and reports an unresolvable core package as absent', () => {
    const root = tree()
    writeJson(join(root, 'package.json'), { version: '0.2.2-rc.5' })
    const packageName = CORE_PACKAGES[0]
    expect(resolveInstalledVersion(packageName, requireMap({ [packageName + '/package.json']: join(root, 'package.json') }), '/private/root')).toBe('0.2.2-rc.5')
    expect(resolveInstalledVersion(packageName, requireMap({}), '/private/root')).toBeUndefined()
  })

  it('never looks for the plugin root while resolving a non-host-service package', () => {
    const root = tree()
    writeJson(join(root, 'package.json'), { version: '0.2.2-rc.5' })
    const packageName = CORE_PACKAGES[0]
    const requested: string[] = []
    const require = {
      resolve: (specifier: string) => {
        requested.push(specifier)
        return join(root, 'package.json')
      },
    } as unknown as NodeRequire
    expect(resolveInstalledVersion(packageName, require)).toBe('0.2.2-rc.5')
    // Only the package itself is resolved: the private-root boundary is a
    // host-service concern and must not trigger a filesystem walk here.
    expect(requested).toEqual([packageName + '/package.json'])
  })
})

describe('release-set judgement', () => {
  it('judges empty, mixed, unsupported and supported release sets', () => {
    expect(judgeReleaseSet([], []).verdict).toBe('incomplete')
    expect(judgeReleaseSet(['0.2.2-rc.5', '0.2.3'], []).verdict).toBe('mixed')
    expect(judgeReleaseSet(['0.9.9'], []).verdict).toBe('unsupported')
    expect(judgeReleaseSet([SUPPORTED_DSH_RELEASES[0]], []).verdict).toBe('supported')
  })
})
