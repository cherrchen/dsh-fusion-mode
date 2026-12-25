import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VirtualFileSystem, virtualFsModule } from './m8e-eng-tooling-virtual-fs'

/**
 * Declaration assembly reads the workspace `tsc` output and writes the
 * published `lib/types` closure. These cases drive the real TypeScript parser
 * and the real offset-based specifier rewriting against a virtual workspace,
 * so the assertions are about the declarations the script actually emits and
 * the closure it actually validates.
 */

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

function baseTree(): VirtualFileSystem {
  const tree = new VirtualFileSystem(REPO_ROOT)
  tree.addFile('packages/bundle/package.json', JSON.stringify({
    name: 'dsh-fusion-preset',
    dependencies: { yaml: '^2.0.0' },
    peerDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5' },
  }))
  tree.addFile('packages/contracts/dist/index.d.ts', [
    "import type { HostThing } from '@dsh-fusion-preset/host'",
    "import type { Y } from 'yaml'",
    "import type { Stats } from 'node:fs'",
    "export * from './nested/deep.ts'",
    "export type * from './util.tsx'",
    "export * from './extra.js'",
    "export * from './sub/module.ts'",
    "export * from './extensionless'",
    "export * from '@dsh-fusion-preset/contracts'",
    'import legacy = require("@dsh-fusion-preset/host/compat")',
    "export type Lazy = import('@dsh-fusion-preset/client').Client",
    'export declare const value: HostThing & Y & Stats',
    'export { legacy }',
  ].join('\n'))
  tree.addFile('packages/contracts/dist/nested/deep.d.ts', [
    "export * from '@dsh-fusion-preset/host/service'",
    "export * from '@dsh-fusion-preset/host/mode'",
    'export declare const deep: number',
  ].join('\n'))
  tree.addFile('packages/contracts/dist/util.d.ts', "export * from '@dsh-fusion-preset/host/role'\nexport declare const util: number")
  tree.addFile('packages/contracts/dist/extra.d.ts', "export * from '@dsh-fusion-preset/host/collab-tools'\nexport declare const extra: number")
  tree.addFile('packages/contracts/dist/sub/module.d.ts', [
    "export type { ContractsThing } from '@dsh-fusion-preset/contracts'",
    "export * from '@dsh-fusion-preset/host/mode'",
    'export declare const mod: number',
  ].join('\n'))
  tree.addFile('packages/contracts/dist/extensionless.d.ts', 'export declare const extensionless: number')
  tree.addFile('packages/contracts/dist/README.md', 'not a declaration')
  // A nested declaration importing the contracts root exercises a '..' rewrite.
  tree.addFile('packages/host/dist/nested/file.d.ts', [
    "export type { ContractsThing } from '@dsh-fusion-preset/contracts'",
    'export declare const file: number',
  ].join('\n'))
  tree.addFile('packages/host/dist/index.d.ts', "export * from './nested/file.js'\nexport declare const host: number")
  tree.addFile('packages/host/dist/compat.d.ts', "export declare const compat: number")
  tree.addFile('packages/host/dist/service.d.ts', "export declare const service: number")
  tree.addFile('packages/host/dist/mode.d.ts', "export declare const mode: number")
  tree.addFile('packages/host/dist/role-row.d.ts', "export declare const role: number")
  tree.addFile('packages/host/dist/collab-tools-row.d.ts', "export declare const tools: number")
  tree.addFile('packages/client/dist/index.d.ts', 'export interface ClientSurface { readonly name: string }')
  return tree
}

async function runAssembly(tree: VirtualFileSystem, options: { readFailure?: string } = {}) {
  const logs: string[] = []
  const errors: string[] = []
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  const savedExitCode = process.exitCode
  process.exitCode = undefined
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error('EXIT:' + String(code))
  }) as typeof process.exit)
  const base = await virtualFsModule(tree)
  const readFileSync = base.readFileSync as (path: string | URL, encoding?: string) => string | Buffer
  vi.doMock('node:fs', () => ({
    ...base,
    readFileSync: (path: string | URL, encoding?: string) => {
      if (options.readFailure !== undefined && String(path).replace(/\\/g, '/').endsWith(options.readFailure)) throw new String('plain-string-failure')
      return readFileSync(path, encoding)
    },
  }))
  vi.resetModules()
  let thrown: Error | null = null
  let module: unknown = null
  try {
    module = await import('../../scripts/assemble-declarations.mjs?case=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    vi.doUnmock('node:fs')
    vi.resetModules()
  }
  const result = { logs, errors, exitCode: process.exitCode, thrown, module }
  process.exitCode = savedExitCode
  return result
}

function emitted(tree: VirtualFileSystem, path: string): string {
  return String(tree.readFile(path))
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('declaration assembly', () => {
  it('rewrites every private specifier into a package-relative closure and emits the entries', async () => {
    const tree = baseTree()
    const { logs, errors, exitCode } = await runAssembly(tree)
    expect(errors).toEqual([])
    expect(exitCode).toBeUndefined()
    expect(logs[0]).toMatch(/^\[assemble-declarations\] entries=7 declaration files=\d+ maxRSS=\d+MB$/u)

    const contracts = emitted(tree, 'packages/bundle/lib/types/contracts/index.d.ts')
    expect(contracts).not.toContain('@dsh-fusion-preset/')
    expect(contracts).toContain("from '../host/index.js'")
    expect(contracts).toContain("from './nested/deep.js'")
    expect(contracts).toContain("from './util.js'")
    expect(contracts).toContain("from './sub/module.js'")
    expect(contracts).toContain("from './extensionless'")
    expect(contracts).toContain("from './index.js'")
    expect(contracts).toContain("require(\"../host/compat.js\")")
    expect(contracts).toContain("import('../client/index.js')")
    expect(contracts).toContain("from 'yaml'")
    expect(contracts).toContain("from 'node:fs'")

    const nested = emitted(tree, 'packages/bundle/lib/types/host/nested/file.d.ts')
    expect(nested).toContain("from '../../contracts/index.js'")
    const service = emitted(tree, 'packages/bundle/lib/types/host/service.d.ts')
    expect(service).toBe('export declare const service: number')
    const index = emitted(tree, 'packages/bundle/lib/index.d.ts')
    expect(index).toBe("export * from './types/host/index.js'\n")
    expect(emitted(tree, 'packages/bundle/lib/service.d.ts')).toBe("export { default } from './types/host/service.js'\n")
    expect(emitted(tree, 'packages/bundle/lib/client.d.ts')).toBe("export * from './types/client/index.js'\n")
  })

  it('accepts a manifest that declares only optional dependencies', async () => {
    const tree = baseTree()
    tree.addFile('packages/bundle/package.json', JSON.stringify({
      name: 'dsh-fusion-preset',
      optionalDependencies: { yaml: '^2.0.0' },
    }))
    const { exitCode, errors } = await runAssembly(tree)
    expect(errors).toEqual([])
    expect(exitCode).toBeUndefined()
  })

  it('refuses a workspace whose tsc declarations were never built', async () => {
    const tree = baseTree()
    tree.rm('packages/host/dist/index.d.ts')
    const { errors, thrown, logs } = await runAssembly(tree)
    expect(logs).toEqual([])
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toContain('missing host declarations at')
    expect(errors[0]).toContain('(run the workspace build first)')
  })

  it('refuses a declaration that keeps an absolute path', async () => {
    const tree = baseTree()
    tree.addFile('packages/client/dist/index.d.ts', 'export declare const root: string\n// /tmp/leaked\n')
    const { errors, thrown } = await runAssembly(tree)
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toBe('[assemble-declarations] client/index.d.ts contains an absolute path outside the package')
  })

  it('refuses a file: URL in a declaration', async () => {
    const tree = baseTree()
    tree.addFile('packages/client/dist/index.d.ts', 'export declare const url: string\n// file:///secret\n')
    const { errors, thrown } = await runAssembly(tree)
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toContain('contains an absolute path outside the package')
  })

  it('refuses an unresolved declaration reference', async () => {
    const tree = baseTree()
    tree.addFile('packages/client/dist/index.d.ts', "export * from './missing.js'\n")
    const { errors, thrown } = await runAssembly(tree)
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toBe('[assemble-declarations] client/index.d.ts has an unresolved declaration reference: ./missing.js -> client/missing.d.ts')
  })

  it('refuses an undeclared external type dependency but accepts node builtins', async () => {
    const tree = baseTree()
    tree.addFile('packages/client/dist/index.d.ts', "import type { X } from 'left-pad'\nimport type { Y } from '@scope/unlisted'\nexport declare const value: X | Y\n")
    const { errors, thrown } = await runAssembly(tree)
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toBe('[assemble-declarations] client/index.d.ts references an undeclared external type dependency: left-pad')

    const scoped = baseTree()
    scoped.addFile('packages/client/dist/index.d.ts', "import type { Y } from '@scope/unlisted'\nexport declare const value: Y\n")
    const scopedResult = await runAssembly(scoped)
    expect(scopedResult.errors[0]).toContain('undeclared external type dependency: @scope/unlisted')
  })

  it('refuses an entry whose target declaration was not emitted', async () => {
    const tree = new VirtualFileSystem(REPO_ROOT)
    tree.addFile('packages/bundle/package.json', JSON.stringify({ name: 'dsh-fusion-preset' }))
    tree.addFile('packages/contracts/dist/index.d.ts', 'export declare const contracts: number\n')
    tree.addFile('packages/host/dist/index.d.ts', 'export declare const host: number\n')
    tree.addFile('packages/host/dist/compat.d.ts', 'export declare const compat: number\n')
    tree.addFile('packages/host/dist/service.d.ts', 'export declare const service: number\n')
    tree.addFile('packages/host/dist/role-row.d.ts', 'export declare const role: number\n')
    tree.addFile('packages/host/dist/collab-tools-row.d.ts', 'export declare const tools: number\n')
    tree.addFile('packages/client/dist/index.d.ts', 'export declare const client: number\n')
    const { errors, thrown } = await runAssembly(tree)
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toBe('[assemble-declarations] mode.d.ts targets a missing declaration: ./types/host/mode.js')
  })

  it('prints a thrown non-Error value through the shared failure path', async () => {
    const tree = baseTree()
    const { errors, thrown } = await runAssembly(tree, { readFailure: 'client/dist/index.d.ts' })
    expect(thrown?.message).toBe('EXIT:1')
    expect(errors[0]).toBe('[assemble-declarations] plain-string-failure')
  })

  it('rejects a crafted declaration that still references private or source paths', async () => {
    const assembled = await runAssembly(baseTree())
    const module = assembled.module as typeof import('../../scripts/assemble-declarations.mjs')
    expect(() => module.validateDeclaration('probe.d.ts', "export type T = '@dsh-fusion-preset/hidden'"))
      .toThrow('probe.d.ts still references a private workspace package')
    expect(() => module.validateDeclaration('probe.d.ts', "export * from './kept.ts'"))
      .toThrow('probe.d.ts keeps a source extension in a published declaration: ./kept.ts')
  })

  it('validates entry targets against an injected declaration directory', async () => {
    const assembled = await runAssembly(baseTree())
    const module = assembled.module as typeof import('../../scripts/assemble-declarations.mjs')
    const libDir = join(REPO_ROOT, 'packages', 'bundle', 'lib')
    expect(() => module.validateEntries([['probe.d.ts', "export * from './types/host/index'"]], libDir)).not.toThrow()
    expect(() => module.validateEntries([['probe.d.ts', "export * from './types/host/missing'"]], libDir))
      .toThrow('probe.d.ts targets a missing declaration: ./types/host/missing')
    const crafted = { startsWith: () => false, split: () => [] }
    expect(module.packageName(crafted)).toBe(crafted)
  })

  it('leaves versions and public names untouched when no private specifier remains', async () => {
    const tree = baseTree()
    tree.addFile('packages/client/dist/index.d.ts', [
      'export interface ClientSurface {',
      "  readonly channel: 'dsh-fusion-preset'",
      '}',
      '/** @module dsh-fusion-preset/client */',
    ].join('\n'))
    const { exitCode } = await runAssembly(tree)
    expect(exitCode).toBeUndefined()
    const client = emitted(tree, 'packages/bundle/lib/types/client/index.d.ts')
    expect(client).toContain("readonly channel: 'dsh-fusion-preset'")
    expect(client).toContain('@module dsh-fusion-preset/client')
  })
})
