import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `scripts/m3/lock-process.mjs` is the M3 single-writer lock experiment. The
 * primary case imports it and lets it spawn REAL `scripts/m3/lock-phase.ts`
 * processes (plus the real fault-injection child) against one isolated evidence
 * directory, so the takeover, refusal, wrong-owner and SIGKILL recovery
 * scenarios are observed end to end. The remaining cases hold the
 * child-process boundary still to reach the refusal branches a healthy host
 * cannot produce (a child that prints no report, a live holder with no pid, the
 * Windows crash shape); every check assertion stays the driver's own.
 */
const temporary: string[] = []
const consoleLines: string[] = []
const realExit = process.exit
let savedExitCode: typeof process.exitCode
let caseCounter = 0

const CRASH_PHASE = '/scripts/m3/lock-takeover-crash-phase.ts'

beforeAll(() => {
  process.exit = ((code?: number) => { consoleLines.push('exit:' + String(code)) }) as typeof process.exit
})

afterAll(() => {
  process.exit = realExit
})

beforeEach(() => {
  savedExitCode = process.exitCode
  consoleLines.length = 0
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { consoleLines.push(args.map(String).join(' ')) })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('node:child_process')
  vi.resetModules()
  delete process.env.M3_LOCK_EVIDENCE
  process.exitCode = savedExitCode
  while (temporary.length > 0) {
    const dir = temporary.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'm8e-m3-driver-'))
  temporary.push(dir)
  return dir
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('expected an object')
  return value as Record<string, unknown>
}

async function importDriver(evidence: string): Promise<void> {
  process.env.M3_LOCK_EVIDENCE = evidence
  caseCounter += 1
  await import('../../scripts/m3/lock-process.mjs?case=' + String(caseCounter))
}

/** Compress only the driver's own polling pauses so the cases stay bounded. */
function compressPauses(): void {
  const realSetTimeout = globalThis.setTimeout
  vi.stubGlobal('setTimeout', ((callback: () => void, delay?: number, ...args: unknown[]) =>
    realSetTimeout(callback, delay !== undefined && delay >= 100 && delay <= 300 ? 1 : delay, ...args)) as typeof setTimeout)
}

type FakeChild = EventEmitter & {
  pid?: number
  stdout: EventEmitter
  stderr: EventEmitter
  kill: () => void
}

function fakeChild(pid?: number): FakeChild {
  const child = new EventEmitter() as FakeChild
  if (pid !== undefined) child.pid = pid
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = () => undefined
  return child
}

type Report = Record<string, unknown>

/**
 * Scripted child-process boundary.
 * - `phaseReports`: one report (or null for "printed nothing") per lock-phase spawnSync call.
 * - `spawnReports`: one report per spawned lock-phase child.
 */
function mockedModule(options: {
  phaseReports: Array<Report | null>
  spawnReports?: Array<Report>
  spawnPid?: number | undefined
  deadPid?: number | undefined
  crashExit?: { code: number | null; signal: NodeJS.Signals | null }
  platform?: 'win32'
}): void {
  let phaseIndex = 0
  let spawnIndex = 0
  const spawnSync = vi.fn((command: string, args: string[]) => {
    if (args[0] === '-e') {
      return options.deadPid === undefined
        ? { status: 0, signal: null, stdout: '', stderr: '', pid: undefined }
        : { status: 0, signal: null, stdout: '', stderr: '', pid: options.deadPid }
    }
    const report = options.phaseReports[Math.min(phaseIndex, options.phaseReports.length - 1)] ?? null
    phaseIndex += 1
    return {
      status: report === null ? 1 : 0,
      signal: null,
      stdout: report === null ? '' : 'M3_LOCK_REPORT:' + JSON.stringify(report) + '\n',
      stderr: report === null ? 'the phase printed no report' : '',
      pid: 700 + phaseIndex,
    }
  })
  const spawn = vi.fn((command: string, args: string[], spawnOptions: { env?: Record<string, string | undefined> } = {}) => {
    const isCrash = args.some(arg => String(arg).replace(/\\/g, '/').endsWith(CRASH_PHASE))
    const isHolder = args[0] === '-e'
    const child = fakeChild(isHolder ? ('spawnPid' in options ? options.spawnPid : 4242) : 800)
    if (isCrash) {
      const exit = options.crashExit ?? (options.platform === 'win32'
        ? { code: 1, signal: null }
        : { code: null, signal: 'SIGKILL' })
      // The real fault-injection child removes the stale main lock and leaves
      // its takeover marker before it is killed inside the removal window.
      const databasePath = spawnOptions.env?.M3_LOCK_DB
      if (typeof databasePath === 'string') {
        rmSync(databasePath + '.lock', { force: true })
        writeFileSync(databasePath + '.lock.takeover', JSON.stringify({ pid: child.pid, nonce: 'takeover', startedAt: new Date().toISOString(), databasePath }))
      }
      setTimeout(() => { child.emit('exit', exit.code, exit.signal) }, 0)
    } else if (!isHolder) {
      const reports = options.spawnReports ?? [{ opened: false, reason: 'locked', message: 'locked' }]
      const report = reports[Math.min(spawnIndex, reports.length - 1)]
      spawnIndex += 1
      setTimeout(() => {
        child.stdout.emit('data', 'phase diagnostics\n')
        child.stderr.emit('data', 'phase stderr\n')
        if (report !== undefined) child.stdout.emit('data', 'M3_LOCK_REPORT:' + JSON.stringify(report) + '\n')
      }, 0)
    }
    return child
  })
  vi.doMock('node:child_process', () => ({ spawn, spawnSync }))
}

describe('M3 single-writer lock experiment driver', () => {
  it('runs the real lock phase processes and records every scenario', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    await importDriver(evidence)
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    const checks = summary.checks as Array<{ name: string; ok: boolean; scenario: string }>
    expect(checks).toHaveLength(41)
    expect(checks.filter(entry => !entry.ok)).toEqual([])
    expect(Array.from(new Set(checks.map(entry => entry.scenario)))).toEqual([
      'concurrent startup',
      'unreadable lock record',
      'stale main lock',
      'wrong owner release',
      'SIGKILL recovery',
      'normal release',
      'stale takeover marker',
      'active takeover marker',
      'crash during takeover cleanup',
      'absent main lock with takeover marker',
    ])
    expect(Number(summary.failures)).toBe(0)
    expect(Number(summary.passed)).toBe(41)
    expect(consoleLines.at(-1)).toContain('41/41 checks passed')
    expect(process.exitCode).toBe(savedExitCode)
    // Windows: ten scenarios spawn twenty-plus real lock-phase children, each
    // paying its unprivileged probe and ACL startup cost.
  }, process.platform === 'win32' ? 480_000 : undefined)

  it('refuses a stale takeover window on the Windows crash shape', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    compressPauses()
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    mockedModule({
      phaseReports: [{ opened: true }],
      spawnReports: [{ opened: true }, { opened: false, reason: 'locked' }, { opened: false, reason: 'locked' }],
      deadPid: 999_999,
      platform: 'win32',
    })
    try {
      await importDriver(evidence)
    } finally {
      if (platform === undefined) delete (process as { platform?: string }).platform
      else Object.defineProperty(process, 'platform', platform)
    }
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    const checks = summary.checks as Array<{ name: string; ok: boolean }>
    expect(checks.some(entry => entry.name === 'takeover crash: the fault-injected child was killed in the exact removal window' && entry.ok)).toBe(true)
  })

  it('records every failed check when the phases print no report', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    compressPauses()
    mockedModule({
      phaseReports: [null],
      spawnReports: [{ opened: true }],
      deadPid: 999_999,
    })
    await importDriver(evidence)
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    const checks = summary.checks as Array<{ name: string; ok: boolean }>
    expect(checks.filter(entry => !entry.ok).length).toBeGreaterThan(10)
    expect(checks.find(entry => entry.name === 'stale lock with a dead pid: a later process may take over')?.ok).toBe(false)
    expect(process.exitCode).toBe(1)
    expect(consoleLines.at(-1)).toContain('checks passed')
  })

  it('evaluates reports whose refusals do not match the expected shape', async () => {
    const dir = tempDir()
    const evidence = join(dir, 'run')
    compressPauses()
    mockedModule({
      phaseReports: [
        { opened: false, reason: 'other' },
        { opened: true },
        { opened: false, reason: 'locked', message: 'locked' },
        { opened: true },
        { opened: true, reopened: false },
        { opened: false },
        { opened: true },
        { opened: false },
        { opened: false },
      ],
      spawnReports: [{ opened: true }],
      deadPid: 999_999,
    })
    await importDriver(evidence)
    const summary = record(JSON.parse(readFileSync(join(evidence, 'summary.json'), 'utf8')) as unknown)
    expect((summary.checks as Array<{ ok: boolean }>).filter(entry => !entry.ok).length).toBeGreaterThan(0)
  })

  it('fails when a probe child never starts', async () => {
    const dir = tempDir()
    compressPauses()
    mockedModule({
      phaseReports: [{ opened: true }],
      spawnReports: [{ opened: true }],
      deadPid: undefined,
    })
    const error = await importDriver(join(dir, 'run')).then(() => null, reason => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('the probe child never started')
  })

  it('fails when the live marker holder never starts', async () => {
    const dir = tempDir()
    compressPauses()
    mockedModule({
      phaseReports: [{ opened: true }],
      spawnReports: [{ opened: false, reason: 'locked', message: 'locked' }],
      deadPid: 999_999,
      spawnPid: undefined,
    })
    const error = await importDriver(join(dir, 'run')).then(() => null, reason => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('the live marker holder never started')
  })
})
