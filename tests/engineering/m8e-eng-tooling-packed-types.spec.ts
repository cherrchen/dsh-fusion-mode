import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'

/**
 * The packed-types gate replaces npm and tsc with recorded results. Its own
 * classification and attribution logic is therefore the code under test: the
 * plugin-free control baseline, the diagnostic buckets, the strict/relaxed
 * passes and every failure verdict the gate must produce.
 */

interface SpawnResponse {
  status: number
  stdout?: string
  stderr?: string
}

interface GateResult {
  calls: Array<{ command: string; args: string[] }>
  logs: string[]
  errors: string[]
  exit: MockInstance
  thrown: Error | null
}

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8e-packed-types-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

async function importHelpers() {
  const dir = scratch()
  const fakeTarball = join(dir, 'candidate.tgz')
  writeFileSync(fakeTarball, 'tarball')
  vi.doMock('node:child_process', () => ({ spawnSync: () => ({ status: 0, signal: null, stdout: '', stderr: '' }) }))
  vi.doMock('node:fs', async importOriginal => {
    const real = await importOriginal<typeof import('node:fs')>()
    return { ...real, existsSync: (path: string) => String(path).endsWith(join('lib', 'index.d.ts')) || real.existsSync(path) }
  })
  vi.doMock('../../scripts/check-pack.mjs', async importOriginal => ({
    ...(await importOriginal<typeof import('../../scripts/check-pack.mjs')>()),
    packTarball: () => ({ dir, tarball: fakeTarball }),
  }))
  vi.spyOn(process, 'exit').mockImplementation((() => undefined) as typeof process.exit)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.resetModules()
  return await import('../../scripts/check-packed-types.mjs?helpers=' + String(Math.random())) as typeof import('../../scripts/check-packed-types.mjs')
}

async function runGate(options: {
  responses: SpawnResponse[]
  hasDeclarations?: boolean
  keep?: boolean
  plainReadFailure?: string
  errorReadFailure?: string
  plainPackFailure?: boolean
  explicitTarball?: boolean
  manifests?: { root?: Record<string, unknown>; bundle?: Record<string, unknown> }
}): Promise<GateResult> {
  const dir = scratch()
  const packDir = join(dir, 'pack')
  const fakeTarball = join(dir, 'candidate.tgz')
  writeFileSync(fakeTarball, 'tarball-bytes')
  const calls: GateResult['calls'] = []
  const logs: string[] = []
  const errors: string[] = []
  let index = 0
  const spawnSync = vi.fn((command: string, args: string[]) => {
    calls.push({ command, args: [...args] })
    const response = options.responses[Math.min(index, options.responses.length - 1)] ?? { status: 0 }
    index += 1
    return {
      pid: 1000 + index,
      status: response.status,
      signal: null,
      ...(response.stdout === undefined ? {} : { stdout: response.stdout }),
      ...(response.stderr === undefined ? {} : { stderr: response.stderr }),
    }
  })
  const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error('EXIT:' + String(code)) }) as typeof process.exit)
  vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => { logs.push(values.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
  const savedKeep = process.env.DSH_TYPES_KEEP
  if (options.keep === true) process.env.DSH_TYPES_KEEP = '1'
  else delete process.env.DSH_TYPES_KEEP
  // `--tarball` mode is read from the process arguments: an explicit release
  // candidate path replaces the gate's own pack entirely.
  const savedArgv = process.argv
  let explicitPath: string | undefined
  if (options.explicitTarball === true) {
    explicitPath = join(dir, 'explicit-candidate.tgz')
    writeFileSync(explicitPath, 'explicit-tarball-bytes')
    process.argv = [...process.argv, '--tarball', explicitPath]
  }
  vi.doMock('node:child_process', () => ({ spawnSync }))
  vi.doMock('node:fs', async importOriginal => {
    const real = await importOriginal<typeof import('node:fs')>()
    return {
      ...real,
      existsSync: (path: string | URL) => (
        String(path).endsWith(join('lib', 'index.d.ts'))
          ? options.hasDeclarations !== false
          : real.existsSync(path)
      ),
      readFileSync: (path: string | URL, encoding?: string) => {
        const key = String(path).replace(/\\/g, '/')
        if (options.plainReadFailure !== undefined && key.endsWith(options.plainReadFailure)) throw new String('plain-gate-failure')
        if (options.errorReadFailure !== undefined && key.endsWith(options.errorReadFailure)) throw new Error('read exploded')
        if (options.manifests?.bundle !== undefined && key.endsWith('packages/bundle/package.json')) return JSON.stringify(options.manifests.bundle)
        if (options.manifests?.root !== undefined && key.endsWith('package.json')) return JSON.stringify(options.manifests.root)
        return real.readFileSync(path, encoding as 'utf8')
      },
    }
  })
  vi.doMock('../../scripts/check-pack.mjs', async importOriginal => ({
    ...(await importOriginal<typeof import('../../scripts/check-pack.mjs')>()),
    packTarball: () => {
      if (options.plainPackFailure === true) throw new String('plain-pack-failure')
      return { dir: packDir, tarball: fakeTarball }
    },
  }))
  vi.resetModules()
  let thrown: Error | null = null
  try {
    await import('../../scripts/check-packed-types.mjs?gate=' + String(Math.random()))
  } catch (error) {
    thrown = error as Error
  } finally {
    process.argv = savedArgv
    if (savedKeep === undefined) delete process.env.DSH_TYPES_KEEP
    else process.env.DSH_TYPES_KEEP = savedKeep
    vi.doUnmock('node:fs')
    vi.doUnmock('node:child_process')
    vi.doUnmock('../../scripts/check-pack.mjs')
    vi.resetModules()
  }
  return { calls, logs, errors, exit, thrown }
}

const UPSTREAM_LINE = '/virtual/root/node_modules/@types/react/index.d.ts(10,2): error TS2322: upstream baseline'
const NORMALIZED_UPSTREAM = 'node_modules/@types/react/index.d.ts(10,2): error TS2322: upstream baseline'

afterEach(() => {
  vi.restoreAllMocks()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

describe('packed types helpers', () => {
  it('prefers the development pin and otherwise uses the lower bound of a range', async () => {
    const { peerVersion } = await importHelpers()
    const pins = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8')).devDependencies
    expect(peerVersion('@deepseek-ai/dsh-client-ui-chat', '0.3.0-rc.1 || 0.3.0-rc.4')).toBe(pins['@deepseek-ai/dsh'])
    expect(peerVersion('@deepseek-ai/cordis', '~4.2.0')).toBe(pins['@deepseek-ai/cordis'])
    expect(peerVersion('typescript', '^6.0.3')).toBe('6.0.3')
    expect(peerVersion('@types/react', '^18.3.31')).toBe('18.3.31')
    expect(peerVersion('@deepseek-ai/not-pinned', '^1.4.0 || ^2.0.0')).toBe('1.4.0')
    expect(peerVersion('@deepseek-ai/not-pinned', '>=3.4.0')).toBe('>=3.4.0')
    expect(peerVersion('@deepseek-ai/not-pinned', '~4.0.1 || ^4.1.0')).toBe('4.0.1')
    expect(peerVersion('typescript', '^7.0.0')).toBe('7.0.0')
  })

  it('normalizes unix and Windows temp roots out of diagnostics', async () => {
    const { normalizeDiagnostic } = await importHelpers()
    expect(normalizeDiagnostic(UPSTREAM_LINE)).toBe(NORMALIZED_UPSTREAM)
    expect(normalizeDiagnostic('C:\\work\\node_modules/@types/node/index.d.ts(1,1): error TS1: x'))
      .toBe('node_modules/@types/node/index.d.ts(1,1): error TS1: x')
    expect(normalizeDiagnostic('relative/path.ts(1,1): error TS1: x')).toBe('relative/path.ts(1,1): error TS1: x')
  })

  it('classifies diagnostics by the package that owns them', async () => {
    const { classifyDiagnostics } = await importHelpers()
    const output = [
      '/virtual/root/node_modules/dsh-fusion-preset/lib/index.d.ts(1,2): error TS1: own',
      UPSTREAM_LINE,
      'consumer.ts(1,2): error TS1: consumer',
      'control.ts(1,2): error TS1: control',
      'tsconfig.json(1,2): error TS1: config',
      'src/unattributed.ts(1,2): error TS1: unattributed',
      'no diagnostic here',
    ].join('\n')
    const classified = classifyDiagnostics(output)
    expect(classified.inPackage).toHaveLength(1)
    expect(classified.upstream).toEqual([NORMALIZED_UPSTREAM])
    expect(classified.consumer).toHaveLength(3)
    expect(classified.unknown).toHaveLength(1)
    expect(classified.total).toBe(6)
  })
})

describe('packed types gate outcomes', () => {
  it('refuses to run before the bundle declarations exist', async () => {
    const result = await runGate({ responses: [{ status: 0 }], hasDeclarations: false })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.calls).toEqual([])
    expect(result.errors[0]).toBe('[types:packed] declarations are missing — run `pnpm build` first')
  })

  it('passes a strict check and reports no tolerated upstream diagnostics', async () => {
    const result = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 0 }] })
    expect(result.thrown).toBeNull()
    expect(result.logs.some(line => line.startsWith('[types:packed] tarball='))).toBe(true)
    expect(result.logs.some(line => /^\[types:packed\] installed tarball \+ \d+ peers \+ toolchain in an independent project$/u.test(line))).toBe(true)
    expect(result.logs).toContain('[types:packed] strict consumer type-check passed with skipLibCheck disabled')
    expect(result.logs).toContain('[types:packed] all seven public entries, representative types and module augmentation resolved')
    const commands = result.calls.map(call => call.args.join(' '))
    expect(commands[0]).toContain('install --no-audit')
    expect(commands[1]).toMatch(/node_modules[\\/]typescript[\\/]bin[\\/]tsc -p tsconfig\.control\.json$/u)
    expect(commands[2]).toMatch(/node_modules[\\/]typescript[\\/]bin[\\/]tsc -p tsconfig\.json$/u)
  })

  it('checks the explicit --tarball candidate instead of packing its own copy', async () => {
    const result = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 0 }], explicitTarball: true })
    expect(result.thrown).toBeNull()
    // Exactly one .tgz reaches npm install, and it is the borrowed candidate —
    // not the self-packed copy the mock would have produced.
    const install = result.calls[0]!
    const tgzArgs = install.args.filter(arg => arg.endsWith('.tgz'))
    expect(tgzArgs).toHaveLength(1)
    expect(tgzArgs[0]).toMatch(/explicit-candidate\.tgz$/u)
    expect(result.logs.some(line => line.startsWith('[types:packed] tarball=') && line.includes('explicit-candidate.tgz'))).toBe(true)
  })

  it('reports upstream diagnostics the plugin-free control still shows', async () => {
    const result = await runGate({ responses: [{ status: 0 }, { status: 0, stdout: UPSTREAM_LINE + '\n' }, { status: 0 }] })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[types:packed] the plugin-free control still shows 1 upstream declaration diagnostic(s); none reached the plugin consumer')
  })

  it('fails when npm install cannot install the candidate', async () => {
    const result = await runGate({ responses: [{ status: 1, stderr: 'npm ERR! invalid tarball' }] })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toContain('npm install failed (exit 1):')
    expect(result.errors[0]).toContain('npm ERR! invalid tarball')
    expect(result.calls).toHaveLength(1)
  })

  it('refuses an invalid plugin-free control compilation', async () => {
    const controlLines = [
      '/virtual/root/node_modules/dsh-fusion-preset/lib/x.d.ts(1,2): error TS1: own',
      'consumer.ts(1,2): error TS1: consumer',
      'src/unattributed.ts(1,2): error TS1: unknown',
    ].join('\n')
    const result = await runGate({ responses: [{ status: 0 }, { status: 1, stdout: controlLines }] })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toContain('the control (plugin-free) compilation is invalid, so no upstream baseline can be trusted:')
    expect(result.calls).toHaveLength(2)
  })

  it('refuses diagnostics attributable to this package, the consumer or nothing at all', async () => {
    const inPackage = await runGate({
      responses: [{ status: 0 }, { status: 0 }, { status: 1, stdout: '/virtual/root/node_modules/dsh-fusion-preset/lib/index.d.ts(1,2): error TS1: own\n' }],
    })
    expect(inPackage.errors[0]).toContain('the published declarations do not type-check (1 diagnostics in dsh-fusion-preset):')

    const consumer = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 1, stdout: 'consumer.ts(1,2): error TS1: consumer\n' }] })
    expect(consumer.errors[0]).toContain('the consumer program itself is invalid (test bug, not a package bug):')

    const unknown = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 1, stdout: 'src/unattributed.ts(1,2): error TS1: unknown\n' }] })
    expect(unknown.errors[0]).toContain('consumer compilation failed with diagnostics that cannot be attributed to any package:')

    const nothingOnStdout = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 1, stdout: 'no diagnostics at all\n' }] })
    expect(nothingOnStdout.errors[0]).toBe('[types:packed] FAIL consumer compilation failed with no classifiable diagnostic:\nno diagnostics at all\n')

    const nothing = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 1 }] })
    expect(nothing.errors[0]).toBe('[types:packed] FAIL consumer compilation failed with no classifiable diagnostic:\n')
  })

  it('fails an upstream diagnostic the plugin-free control does not reproduce', async () => {
    const notReproduced = await runGate({
      responses: [{ status: 0 }, { status: 0 }, { status: 1, stdout: UPSTREAM_LINE + '\n' }],
    })
    expect(notReproduced.thrown?.message).toBe('EXIT:1')
    expect(notReproduced.errors[0]).toContain('this package introduces 1 upstream diagnostic(s) the plugin-free control does not reproduce:')
    expect(notReproduced.calls.some(call => call.args.includes('--skipLibCheck'))).toBe(false)
  })

  it('fails the skipLibCheck pass when this package still reports a diagnostic', async () => {
    const relaxedFailure = await runGate({
      responses: [
        { status: 0 },
        { status: 0, stdout: UPSTREAM_LINE + '\n' },
        { status: 1, stdout: UPSTREAM_LINE + '\n' },
        { status: 1, stdout: UPSTREAM_LINE + '\n/virtual/root/node_modules/dsh-fusion-preset/lib/x.d.ts(1,2): error TS1: own\n' },
      ],
    })
    expect(relaxedFailure.thrown?.message).toBe('EXIT:1')
    expect(relaxedFailure.errors[0]).toContain('with skipLibCheck the consumer still reports 1 diagnostics in this package, its consumer or unattributed:')
  })

  it('passes the relaxed pass after tolerating a reproduced upstream diagnostic', async () => {
    const result = await runGate({
      responses: [
        { status: 0 },
        { status: 0, stdout: UPSTREAM_LINE + '\n' },
        { status: 1, stdout: UPSTREAM_LINE + '\n' },
        { status: 0 },
      ],
    })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[types:packed] upstream declaration diagnostics reproduced by the plugin-free control: 1')
    expect(result.logs).toContain('  control baseline: ' + NORMALIZED_UPSTREAM)
    expect(result.logs).toContain('[types:packed] OK with skipLibCheck: this package resolves and exposes the expected surface')
  })

  it('reads strict and relaxed diagnostics that arrived on stderr only', async () => {
    const result = await runGate({
      responses: [
        { status: 0 },
        { status: 0, stdout: UPSTREAM_LINE + '\n' },
        { status: 1, stderr: UPSTREAM_LINE + '\n' },
        { status: 1, stderr: '/virtual/root/node_modules/dsh-fusion-preset/lib/x.d.ts(1,2): error TS1: own\n' },
      ],
    })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toContain('with skipLibCheck the consumer still reports 1 diagnostics in this package, its consumer or unattributed:')
  })

  it('keeps the temporary project for inspection when asked to', async () => {
    const result = await runGate({ responses: [{ status: 0 }, { status: 0 }, { status: 0 }], keep: true })
    expect(result.thrown).toBeNull()
    const kept = result.logs.find(line => line.startsWith('[types:packed] kept '))
    expect(kept).toBeDefined()
  })

  it('reports a non-Error failure from its own setup through the outer handler', async () => {
    const result = await runGate({ responses: [{ status: 0 }], plainReadFailure: 'packages/bundle/package.json' })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toBe('[types:packed] FAIL plain-gate-failure')
  })

  it('reports an Error from its own setup through the outer handler', async () => {
    const result = await runGate({ responses: [{ status: 0 }], errorReadFailure: 'packages/bundle/package.json' })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toBe('[types:packed] FAIL read exploded')
  })

  it('reports a non-Error thrown inside its main body', async () => {
    const result = await runGate({ responses: [{ status: 0 }], plainPackFailure: true })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toBe('[types:packed] FAIL plain-pack-failure')
  })

  it('derives the toolchain and peers from whatever the manifests declare', async () => {
    const result = await runGate({
      responses: [{ status: 0 }, { status: 0 }, { status: 0 }],
      manifests: {
        root: {},
        bundle: { name: 'dsh-fusion-preset', peerDependencies: { '@scope/peer': '^1.2.0 || ^2.0.0' } },
      },
    })
    expect(result.thrown).toBeNull()
    const install = result.calls[0]!
    expect(install.args).toContain('@scope/peer@1.2.0')
    expect(install.args).toContain('typescript@^6.0.3')
    expect(install.args).toContain('@types/node@^22.0.0')
    expect(result.logs).toContain('[types:packed] installed tarball + 1 peers + toolchain in an independent project')
  })

  it('runs with no peer dependencies when the manifest declares none', async () => {
    const result = await runGate({
      responses: [{ status: 0 }, { status: 0 }, { status: 0 }],
      manifests: { root: {}, bundle: { name: 'dsh-fusion-preset' } },
    })
    expect(result.thrown).toBeNull()
    expect(result.logs).toContain('[types:packed] installed tarball + 0 peers + toolchain in an independent project')
  })

  it('tolerates an install failure whose stderr was not captured', async () => {
    const result = await runGate({ responses: [{ status: 1 }] })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toBe('[types:packed] FAIL npm install failed (exit 1):\n')
  })

  it('classifies a control output that arrived on stderr only', async () => {
    const result = await runGate({ responses: [{ status: 0 }, { status: 1, stderr: 'consumer.ts(1,2): error TS1: consumer\n' }] })
    expect(result.thrown?.message).toBe('EXIT:1')
    expect(result.errors[0]).toContain('the control (plugin-free) compilation is invalid')
  })
})
