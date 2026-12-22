import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The packed-types gate is a top-level script: importing it executes main().
 * The npm install and the TypeScript compilations are replaced by controlled
 * results so the gate's own classification and budget decisions run
 * in-process, including the plugin-free control baseline comparison.
 */
async function runGate(responses: Array<{ status: number; stdout?: string; stderr?: string }>) {
  const dir = mkdtempSync(join(tmpdir(), 'packed-types-gate-'))
  const fakeTarball = join(dir, 'candidate.tgz')
  writeFileSync(fakeTarball, 'fake-tarball-bytes')
  const calls: Array<{ command: string; args: string[] }> = []
  let index = 0
  const spawnSync = vi.fn((command: string, args: string[]) => {
    calls.push({ command, args })
    const response = responses[Math.min(index, responses.length - 1)]!
    index += 1
    return { pid: 1000 + index, status: response.status, signal: null, stdout: response.stdout ?? '', stderr: response.stderr ?? '' }
  })
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as typeof process.exit)
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const errors: string[] = []
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')) })
  vi.doMock('node:fs', async (importOriginal) => {
    const real = await importOriginal<typeof import('node:fs')>()
    return { ...real, existsSync: (path: string) => String(path).endsWith(join('lib', 'index.d.ts')) || real.existsSync(path) }
  })
  vi.doMock('node:child_process', () => ({ spawnSync }))
  vi.doMock('../../scripts/check-pack.mjs', async importOriginal => ({
    ...(await importOriginal<typeof import('../../scripts/check-pack.mjs')>()),
    packTarball: () => ({ dir, tarball: fakeTarball }),
  }))
  vi.resetModules()
  try {
    await import('../../scripts/check-packed-types.mjs?gate=' + String(Math.random()))
    return { calls, exit, log, errors, thrown: null as Error | null }
  } catch (error) {
    return { calls, exit, log, errors, thrown: error as Error }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const upstreamLine = 'node_modules/@types/react/index.d.ts(10,2): error TS2322: upstream baseline diagnostic'

describe('packed types gate classification', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.doUnmock('node:fs')
    vi.doUnmock('node:child_process')
    vi.doUnmock('../../scripts/check-pack.mjs')
    vi.resetModules()
  })

  it('accepts a strict consumer type-check without diagnostics and never exits', async () => {
    const result = await runGate([{ status: 0 }, { status: 0 }, { status: 0 }])
    expect(result.thrown).toBeNull()
    expect(result.exit).not.toHaveBeenCalled()
    expect(result.calls.some(call => call.args.includes('tsconfig.control.json'))).toBe(true)
    expect(result.calls.some(call => call.args.includes('tsconfig.json'))).toBe(true)
  })

  it('tolerates an upstream diagnostic the plugin-free control reproduces, then re-checks with skipLibCheck', async () => {
    const result = await runGate([
      { status: 0 },
      { status: 0, stdout: upstreamLine + '\n' },
      { status: 1, stdout: upstreamLine + '\n' },
      { status: 0 },
    ])
    expect(result.thrown).toBeNull()
    expect(result.exit).not.toHaveBeenCalled()
    const relaxed = result.calls.filter(call => call.args.includes('--skipLibCheck'))
    expect(relaxed).toHaveLength(1)
  })

  it('fails when the plugin introduces an upstream diagnostic the control cannot reproduce', async () => {
    const result = await runGate([{ status: 0 }, { status: 0 }, { status: 1, stdout: upstreamLine + '\n' }])
    expect(result.thrown).toBeNull()
    expect(result.exit).toHaveBeenCalledWith(1)
    expect(result.errors.join('\n')).toContain('does not reproduce')
    expect(result.calls.some(call => call.args.includes('--skipLibCheck'))).toBe(false)
  })
})
