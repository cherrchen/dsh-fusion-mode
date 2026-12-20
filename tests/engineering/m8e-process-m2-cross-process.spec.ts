import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `scripts/m2/cross-process.mjs` is the M2 process experiment itself. The
 * primary case imports it and lets it spawn REAL `scripts/m2/phase.ts`
 * processes against one isolated evidence directory, so the driver's own
 * sequence, artifacts and check outcomes are observed end to end. The
 * remaining cases hold the child-process boundary still to exercise the
 * failure and platform branches a healthy host cannot produce (build failure,
 * a child that prints no report, a holder that never acquires the lock, the
 * Windows termination shape), without weakening any assertion.
 */
const temporary: string[] = []
const exitCodes: number[] = []
const consoleLines: string[] = []
const realExit = process.exit
let caseCounter = 0

beforeAll(() => {
  process.exit = ((code?: number) => { exitCodes.push(code ?? 0) }) as typeof process.exit
})

afterAll(() => {
  process.exit = realExit
})

beforeEach(() => {
  exitCodes.length = 0
  consoleLines.length = 0
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { consoleLines.push(args.map(String).join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { consoleLines.push(args.map(String).join(' ')) })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('node:child_process')
  vi.resetModules()
  delete process.env.M2_COVERAGE_EVIDENCE
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m2-driver-'))
  temporary.push(dir)
  return dir
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('expected an object')
  return value as Record<string, unknown>
}

async function importDriver(evidence: string): Promise<void> {
  process.env.M2_COVERAGE_EVIDENCE = evidence
  caseCounter += 1
  await import('../../scripts/m2/cross-process.mjs?case=' + String(caseCounter))
}

function controlClock(): { advance: (ms: number) => void } {
  let current = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => current)
  return { advance: (ms: number) => { current += ms } }
}

const wait = async (ms: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, ms)
  await promise
}

type FakeChild = EventEmitter & {
  pid: number
  stdout: EventEmitter
  stderr: EventEmitter
  kill: () => void
}

function fakeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild
  child.pid = 4242
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = () => undefined
  return child
}

type ModeOutput = { status: number; signal: NodeJS.Signals | null; stdout: string; stderr: string }

/** Scripted child-process boundary for one driver mode. */
function mockedModule(options: {
  buildFails?: boolean
  allFail?: boolean
  platform?: 'win32'
  onCreate?: (mode: string, env: Record<string, string | undefined>) => void
  onSpawn?: (child: FakeChild) => void
}): void {
  let tryOpenCount = 0
  let pid = 100
  const spawnSync = vi.fn((command: string, _args: string[], syncOptions: { env?: Record<string, string | undefined> } = {}) => {
    if (command === 'pnpm') {
      return options.buildFails === true
        ? { status: 1, signal: null, stdout: 'build failed', stderr: 'build stderr', pid: 11 }
        : { status: 0, signal: null, stdout: '', stderr: '', pid: 11 }
    }
    pid += 1
    const mode = syncOptions.env?.M2_MODE ?? ''
    if (options.allFail === true) return { status: 1, signal: null, stdout: '', stderr: '', pid }
    options.onCreate?.(mode, syncOptions.env ?? {})
    const output: ModeOutput = (() => {
      switch (mode) {
        case 'seed': return { status: 0, signal: null, stdout: 'M2_REPORT:{"ok":true}\n', stderr: '' }
        case 'verify': return { status: 0, signal: null, stdout: 'M2_REPORT:{"ok":true,"checks":[{"name":"kept","ok":true}]}\n', stderr: '' }
        case 'crash':
        case 'stop-then-crash':
          return options.platform === 'win32'
            ? { status: 1, signal: null, stdout: 'M2_REPORT:{"ok":true,"phase":"about-to-die"}\n', stderr: '' }
            : { status: 0, signal: 'SIGKILL', stdout: 'M2_REPORT:{"ok":true,"phase":"about-to-die"}\n', stderr: '' }
        case 'verify-uncertain': return { status: 0, signal: null, stdout: 'M2_REPORT:{"ok":true,"checks":[{"name":"frozen","ok":true}],"recovery":{"uncertain":1,"unknownEffects":1}}\n', stderr: '' }
        case 'verify-stopped': return { status: 0, signal: null, stdout: 'M2_REPORT:{"ok":true,"checks":[{"name":"stopped","ok":true}]}\n', stderr: '' }
        case 'try-open': {
          tryOpenCount += 1
          return { status: 0, signal: null, stdout: 'M2_REPORT:' + JSON.stringify({ locked: tryOpenCount === 1 }) + '\n', stderr: '' }
        }
        default: return { status: 0, signal: null, stdout: '', stderr: '' }
      }
    })()
    return { ...output, pid }
  })
  const spawn = vi.fn(() => {
    const child = fakeChild()
    options.onSpawn?.(child)
    return child
  })
  vi.doMock('node:child_process', () => ({ spawn, spawnSync }))
}

describe('M2 cross-process experiment driver', () => {
  it('runs the real phase process sequence and records every check', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    await importDriver(evidence)
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    const checks = summary.checks as Array<{ name: string; ok: boolean }>
    expect(checks).toHaveLength(19)
    expect(checks.filter(entry => !entry.ok)).toEqual([])
    expect(checks.map(entry => entry.name)).toEqual(expect.arrayContaining([
      'the seeding process exits cleanly',
      'the verifying process is a different OS process',
      'the uncertain verifier reports one frozen domain',
      'a second process is refused while a live writer holds the database',
      'the database opens again after the writer released it',
    ]))
    expect(exitCodes).toEqual([])
    expect(consoleLines.at(-2)).toBe('[m2:cross-process] 19/19 checks passed')
    const processes = summary.processes as Array<{ mode: string }>
    expect(processes.map(entry => entry.mode)).toEqual(expect.arrayContaining([
      'seed', 'verify', 'crash', 'verify-uncertain', 'stop-then-crash', 'verify-stopped', 'try-open', 'hold-lock',
    ]))
    expect((summary.files as Record<string, string>).positiveDb).toContain('positive')
    // Windows: nine real phase processes each pay the unprivileged probe and
    // ACL startup cost before their first durable act.
  }, process.platform === 'win32' ? 300_000 : undefined)

  it('accepts the Windows termination shape for a killed child', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      mockedModule({
        platform: 'win32',
        onCreate: (mode, env) => {
          if (mode === 'seed' || mode === 'crash' || mode === 'stop-then-crash') {
            if (env.M2_DB !== undefined) writeFile(env.M2_DB)
          }
          if (mode === 'seed' && env.M2_STATE !== undefined) writeFile(env.M2_STATE, '{"counts":{}}')
        },
        onSpawn: child => {
          setTimeout(() => {
            child.stdout.emit('data', 'holding-lock\n')
            child.stderr.emit('data', 'holder diagnostics\n')
            child.emit('close', 0, null)
          }, 0)
        },
      })
      await importDriver(evidence)
    } finally {
      if (platform === undefined) delete (process as { platform?: string }).platform
      else Object.defineProperty(process, 'platform', platform)
    }
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    const checks = summary.checks as Array<{ name: string; ok: boolean }>
    expect(checks.every(entry => entry.ok)).toBe(true)
    expect(checks.filter(entry => entry.name.includes('terminated by the platform terminate operation'))).toHaveLength(2)
    expect(exitCodes).toEqual([])
  })

  it('reports every failed check and exits non-zero when the children never report', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    const clock = controlClock()
    mockedModule({
      allFail: true,
      onSpawn: child => {
        setTimeout(() => {
          child.stderr.emit('data', 'holder diagnostics\n')
          child.emit('close', 0, null)
        }, 0)
      },
    })
    const running = importDriver(evidence)
    // The mocked clock freezes between advances, so a single advance can be
    // consumed before the driver even reaches its lock poll — after which the
    // frozen deadline never arrives. Advance repeatedly until the driver
    // settles; a slow host (Windows module import) cannot reorder this race.
    let settled = false
    void running.then(() => { settled = true }, () => { settled = true })
    for (let iteration = 0; iteration < 400 && !settled; iteration += 1) {
      clock.advance(1_000)
      await wait(10)
    }
    await running
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    const checks = summary.checks as Array<{ name: string; ok: boolean }>
    expect(checks).toHaveLength(19)
    expect(checks.filter(entry => !entry.ok).length).toBeGreaterThan(0)
    expect(checks.find(entry => entry.name === 'the seeding process exits cleanly')?.ok).toBe(false)
    expect(checks.find(entry => entry.name === 'a second process is refused while a live writer holds the database')?.ok).toBe(false)
    expect(exitCodes).toEqual([1])
    expect(consoleLines.some(line => line.startsWith('[FAIL] the seeding process exits cleanly'))).toBe(true)
  })

  it('refuses to start the experiment when the contracts build fails', async () => {
    const dir = tempDir()
    mockedModule({
      buildFails: true,
      onSpawn: child => {
        setTimeout(() => {
          child.stdout.emit('data', 'holding-lock\n')
          child.emit('close', 0, null)
        }, 0)
      },
    })
    await importDriver(join(dir, 'run'))
    expect(exitCodes[0]).toBe(1)
    expect(consoleLines).toContain('[m2:cross-process] contracts build failed')
  })
})

/** Create one file (and its directory) for a scripted child result. */
function writeFile(path: string, content = 'x'): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
