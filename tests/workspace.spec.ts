/**
 * Monorepo boundaries and dependency direction.
 *
 * The workspace is intentionally small, but the direction of its edges is a
 * contract: `contracts` is dependency-free, `host` and `client` depend only on
 * contracts and never on each other, and the publishable bundle is the only
 * package that may reach both halves. A cycle or a wrong-side import would not
 * fail a build immediately, so this suite pins the shape while the domains are
 * empty and cheap to move.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPO_ROOT } from './support/repo-root.ts'

interface Manifest {
  name: string
  version: string
  private?: boolean
  engines?: { node?: string }
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

const PACKAGES_DIR = join(REPO_ROOT, 'packages')
const WORKSPACE_PREFIX = '@dsh-fusion-preset/'

const manifests = new Map<string, Manifest>()
for (const entry of readdirSync(PACKAGES_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const manifest = JSON.parse(readFileSync(join(PACKAGES_DIR, entry.name, 'package.json'), 'utf8')) as Manifest
  manifests.set(entry.name, manifest)
}

function workspaceDependencies(manifest: Manifest): string[] {
  return Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })
    .map(([name]) => name)
    .filter(name => name.startsWith(WORKSPACE_PREFIX))
}

describe('the workspace shape', () => {
  it('contains exactly the four planned packages', () => {
    expect([...manifests.keys()].sort()).toEqual(['bundle', 'client', 'contracts', 'host'])
  })

  it('publishes exactly one package, under the user-facing name', () => {
    const published = [...manifests.entries()].filter(([, manifest]) => manifest.private !== true)
    expect(published.map(([directory]) => directory)).toEqual(['bundle'])
    expect(published[0]?.[1].name).toBe('dsh-fusion-preset')
  })

  it('keeps every workspace package at the same version', () => {
    const versions = new Set([...manifests.values()].map(manifest => manifest.version))
    expect([...versions]).toEqual(['0.0.0'])
  })

  it('declares the verified Node floor in the workspace and publishable package', () => {
    const workspace = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as Manifest
    expect(workspace.engines?.node).toBe('>=24.22.3')
    expect(manifests.get('bundle')?.engines?.node).toBe('>=24.22.3')
  })
})

describe('dependency direction', () => {
  it('keeps contracts dependency-free', () => {
    const contracts = manifests.get('contracts')
    expect(contracts?.dependencies ?? {}).toEqual({})
    expect(workspaceDependencies(contracts as Manifest)).toEqual([])
  })

  it('lets host depend only on contracts', () => {
    expect(workspaceDependencies(manifests.get('host') as Manifest)).toEqual(['@dsh-fusion-preset/contracts'])
  })

  it('lets client depend only on contracts', () => {
    expect(workspaceDependencies(manifests.get('client') as Manifest)).toEqual(['@dsh-fusion-preset/contracts'])
  })

  it('lets the bundle assemble host, client, and contracts as build-only inputs', () => {
    const bundle = manifests.get('bundle') as Manifest
    // The published package carries exactly two runtime libraries: the zod
    // instance its Session projection wire schema is built from, and the
    // schemastery schema that declares its native plugin configuration to the
    // Settings domain. Every private workspace package stays a build input that
    // tsdown inlines.
    expect(Object.keys(bundle.dependencies ?? {}).sort()).toEqual(['@deepseek-ai/schemastery', 'zod'])
    expect(workspaceDependencies(bundle).sort()).toEqual([
      '@dsh-fusion-preset/client',
      '@dsh-fusion-preset/contracts',
      '@dsh-fusion-preset/host',
    ])
  })

  it('has no workspace dependency cycle', () => {
    const visited = new Set<string>()
    const visiting = new Set<string>()
    const visit = (name: string): void => {
      if (visited.has(name)) return
      if (visiting.has(name)) throw new Error(`workspace dependency cycle at ${name}`)
      visiting.add(name)
      for (const dependency of workspaceDependencies(manifests.get(name) as Manifest)) {
        visit(dependency.slice(WORKSPACE_PREFIX.length))
      }
      visiting.delete(name)
      visited.add(name)
    }
    for (const name of manifests.keys()) visit(name)
  })
})

function sourceText(directory: string): string {
  const root = join(PACKAGES_DIR, directory, 'src')
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && (full.endsWith('.ts') || full.endsWith('.tsx'))) files.push(full)
    }
  }
  walk(root)
  return files.map(file => readFileSync(file, 'utf8')).join('\n')
}

describe('source-side boundaries', () => {
  it('keeps node, React, and DSH imports out of contracts', () => {
    const source = sourceText('contracts')
    expect(source).not.toMatch(/from ['"]node:/u)
    expect(source).not.toMatch(/['"]react/u)
    expect(source).not.toMatch(/from ['"]@deepseek-ai\//u)
  })

  it('keeps the client half free of Node, host, and database imports', () => {
    const source = sourceText('client')
    expect(source).not.toMatch(/from ['"]node:/u)
    expect(source).not.toMatch(/@dsh-fusion-preset\/host/u)
    expect(source).not.toMatch(/sqlite/iu)
  })

  it('keeps the host half free of React and client imports', () => {
    const source = sourceText('host')
    expect(source).not.toMatch(/['"]react/u)
    expect(source).not.toMatch(/@dsh-fusion-preset\/client/u)
  })
})
