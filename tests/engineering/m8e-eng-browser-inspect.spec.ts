/**
 * Coverage for the platform process inspector and the ownership profile-argv
 * parser: Linux argv/stat reads, ps identity bracketing, pgrep/lsof
 * enumeration and the exact `--user-data-dir` boundaries.
 *
 * The platform is forced and every OS command/file is injected, so these cases
 * run on any host without observing or signalling a real process.
 *
 * @module tests/engineering/m8e-eng-browser-inspect
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
/** Throw one deliberately non-Error value for fault injection. */
function throwLiteral(value: unknown): never {
  throw value
}


const state = vi.hoisted(() => ({
  routes: new Map<string, (args: string[]) => unknown>(),
  reads: new Map<string, () => unknown>(),
  kill: (() => true) as (pid: number, signal?: string | number) => boolean,
  psQueue: [] as string[],
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return {
    ...actual,
    execFileSync(command: string, args: string[]) {
      const route = state.routes.get(command)
      if (route === undefined) {
        const error: Error & { code?: string } = new Error(command + ' is not installed')
        error.code = 'ENOENT'
        throw error
      }
      return route([...args])
    },
  }
})

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    readFileSync(path: unknown, ...rest: unknown[]) {
      if (typeof path === 'string' && state.reads.has(path)) return state.reads.get(path)!()
      return (actual.readFileSync as (...args: unknown[]) => unknown)(path, ...rest)
    },
  }
})

import {
  createSystemProcessInspector,
  createSystemSignalSink,
  defaultChromeLauncher,
  newRunId,
  DEFAULT_CHROME_PATH,
  isPidAlive,
  parseWmicProcessList,
  ProcessOwnership,
} from '../../scripts/e2e/browser.mjs'

const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')!

function setPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value, configurable: true, enumerable: true })
}

/** Route one probe command. */
function route(command: string, handler: (args: string[]) => unknown): void {
  state.routes.set(command, handler)
}

/** Route `/proc` file reads for the Linux identity path. */
function procFile(path: string, value: () => unknown): void {
  state.reads.set(path, value)
}

/** A well-formed `/proc/<pid>/stat` line: state, ppid, ..., starttime at 22. */
function statLine(ppid: number, startTicks: number): string {
  const fields = new Array<string>(19).fill('0')
  fields[0] = 'S'
  fields[1] = String(ppid)
  fields[19] = String(startTicks)
  return '4242 (node worker) ' + fields.join(' ') + '\n'
}

/** Route ps identity and command lines. */
function routePs(identity: () => unknown): void {
  route('ps', args => {
    if (args.includes('command=')) return ' node --flag\n'
    if (state.psQueue.length > 0) return state.psQueue.shift()
    return identity()
  })
}

beforeEach(() => {
  state.routes.clear()
  state.reads.clear()
  state.psQueue.length = 0
  state.kill = () => true
  vi.spyOn(process, 'kill').mockImplementation(((pid: number, signal?: string | number) => state.kill(pid, signal)) as typeof process.kill)
  setPlatform('linux')
})

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(process, 'platform', platformDescriptor)
  state.routes.clear()
  state.reads.clear()
  state.psQueue.length = 0
})

describe('Linux native process identity', () => {
  const PID = 4242

  beforeEach(() => {
    procFile('/proc/' + String(PID) + '/cmdline', () => Buffer.from('chrome\0--user-data-dir=/tmp/p\0'))
    procFile('/proc/' + String(PID) + '/stat', () => statLine(17, 12345))
    procFile('/proc/sys/kernel/random/boot_id', () => 'boot-1\n')
    routePs(() => '  17 Mon Dec  1 18:00:00 2026\n')
  })

  it('reads the native argv, parent and boot-scoped start ticks', () => {
    const identity = createSystemProcessInspector().readIdentity(PID)
    expect(identity).toMatchObject({
      available: true,
      alive: true,
      startTime: 'Mon Dec  1 18:00:00 2026',
      parentPid: 17,
      instanceId: 'linux:boot-1:12345',
      argv: ['chrome', '--user-data-dir=/tmp/p'],
      commandLine: 'node --flag',
      reason: null,
    })
  })

  it('refuses a cmdline without its terminating NUL', () => {
    procFile('/proc/' + String(PID) + '/cmdline', () => Buffer.from('chrome\0--flag'))
    const identity = createSystemProcessInspector().readIdentity(PID)
    expect(identity.argv).toBeNull()
    expect(identity.instanceId).toBe('linux:boot-1:12345')
    expect(identity.reason).toContain('native argv')
  })

  it('reports a non-positive parent and an absent boot id as unprovable native identity', () => {
    procFile('/proc/' + String(PID) + '/stat', () => statLine(0, 12345))
    expect(createSystemProcessInspector().readIdentity(PID)).toMatchObject({ argv: null, instanceId: null, parentPid: 17 })

    procFile('/proc/' + String(PID) + '/stat', () => statLine(17, 0))
    procFile('/proc/sys/kernel/random/boot_id', () => '  \n')
    const identity = createSystemProcessInspector().readIdentity(PID)
    expect(identity.argv).toEqual(['chrome', '--user-data-dir=/tmp/p'])
    expect(identity.instanceId).toBeNull()
    expect(identity.reason).toBeNull()

    procFile('/proc/' + String(PID) + '/stat', () => statLine(17, 12345))
    const noBootId = createSystemProcessInspector().readIdentity(PID)
    expect(noBootId.instanceId).toBeNull()
    expect(noBootId.argv).toEqual(['chrome', '--user-data-dir=/tmp/p'])
  })

  it('returns no native identity when any /proc read fails', () => {
    procFile('/proc/' + String(PID) + '/stat', () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }) })
    expect(createSystemProcessInspector().readIdentity(PID)).toMatchObject({ argv: null, instanceId: null, reason: expect.stringContaining('native argv') })
  })

  it('rejects an identity bracket that changed between the two ps samples', () => {
    state.psQueue.push('  17 Mon Dec  1 18:00:00 2026\n', '  99 Mon Dec  1 18:00:01 2026\n')
    const identity = createSystemProcessInspector().readIdentity(PID)
    expect(identity.startTime).toBeNull()
    expect(identity.parentPid).toBeNull()
    expect(identity.argv).toBeNull()
    expect(identity.reason).toContain('identity changed')
  })

  it('reports an unavailable and an unparseable ps identity line', () => {
    route('ps', args => {
      if (args.includes('command=')) return ''
      const error: Error & { code?: string } = new Error('ps denied')
      error.code = 'EPERM'
      throw error
    })
    expect(createSystemProcessInspector().readIdentity(PID).reason).toContain('ps process identity is not permitted')

    route('ps', args => {
      if (args.includes('command=')) {
        const error: Error & { code?: string } = new Error('no command')
        error.code = 'ENOENT'
        throw error
      }
      return 'not an identity line\n'
    })
    const identity = createSystemProcessInspector().readIdentity(PID)
    expect(identity.reason).toContain('could not be parsed')
    expect(identity.reason).toContain('ps command line is not installed')
    expect(identity.commandLine).toBeNull()
  })
})

describe('platform probes', () => {
  it('rejects invalid and dead process identities', () => {
    const inspector = createSystemProcessInspector()
    expect(inspector.readIdentity(0)).toMatchObject({ available: false, reason: 'invalid pid 0' })
    expect(inspector.readIdentity(-1)).toMatchObject({ available: false, alive: false })
    state.kill = () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }) }
    expect(inspector.readIdentity(4242)).toEqual({
      available: true,
      alive: false,
      startTime: null,
      parentPid: null,
      instanceId: null,
      argv: null,
      commandLine: null,
      reason: null,
    })
    expect(inspector.isAlive(4242)).toBe(false)
  })

  it('enumerates groups by pgrep and distinguishes empty from unavailable', () => {
    const inspector = createSystemProcessInspector()
    expect(inspector.listGroup(0)).toEqual({ available: true, pids: [], reason: null })
    route('pgrep', () => ' 11 \nbad\n0\n-3\n22\n')
    expect(inspector.listGroup(4242)).toEqual({ available: true, pids: [11, 22], reason: null })
    route('pgrep', () => { throw Object.assign(new Error('no match'), { status: 1 }) })
    expect(inspector.listGroup(4242)).toEqual({ available: true, pids: [], reason: null })
    route('pgrep', () => { throw Object.assign(new Error('denied'), { status: 3 }) })
    expect(inspector.listGroup(4242)).toMatchObject({ available: false, pids: [], reason: 'pgrep process group enumeration exited with status 3' })
  })

  it('parses pgrep -fl command lines and reports every failure shape', () => {
    const inspector = createSystemProcessInspector()
    route('pgrep', () => ' 10 chrome --user-data-dir=/tmp/a\n\nbad line\n0 x\n11\n12 helper\n\n')
    expect(inspector.listMatching('token')).toEqual({
      available: true,
      matches: [
        { pid: 10, commandLine: 'chrome --user-data-dir=/tmp/a' },
        { pid: 11, commandLine: '' },
        { pid: 12, commandLine: 'helper' },
      ],
      reason: null,
    })
    route('pgrep', () => { throw Object.assign(new Error('no match'), { status: 1 }) })
    expect(inspector.listMatching('token')).toEqual({ available: true, matches: [], reason: null })
    route('pgrep', () => { throw Object.assign(new Error('denied'), { status: 2 }) })
    expect(inspector.listMatching('token')).toMatchObject({ available: false, matches: [], reason: 'pgrep command line matching exited with status 2' })
    route('pgrep', () => { throw new Error('plain failure') })
    expect(inspector.listMatching('token')).toMatchObject({ available: false, reason: 'pgrep command line matching failed: plain failure' })
  })

  it('escapes regular-expression metacharacters for pgrep patterns', () => {
    const seen: string[][] = []
    route('pgrep', args => { seen.push(args); return '' })
    createSystemProcessInspector().listMatching("run[1]-profile's.*")
    expect(seen[0]?.at(-1)).toBe("run\\[1\\]-profile's\\.\\*")
  })

  it('enumerates listeners with lsof and reports empty versus unavailable', () => {
    const inspector = createSystemProcessInspector()
    expect(inspector.listeningPids(0)).toMatchObject({ available: false, pids: [] })
    route('lsof', () => 'p123\np456\nname\np999\n')
    expect(inspector.listeningPids(9222)).toEqual({ available: true, pids: [123, 456, 999], reason: null })
    route('lsof', () => { throw Object.assign(new Error('empty'), { status: 1 }) })
    expect(inspector.listeningPids(9222)).toEqual({ available: true, pids: [], reason: null })
    route('lsof', () => { throw Object.assign(new Error('denied'), { status: 2 }) })
    expect(inspector.listeningPids(9222)).toMatchObject({ available: false, pids: [], reason: 'lsof listener enumeration exited with status 2' })
  })

  it('sends per-pid and group signals and classifies the OS failures', () => {
    const sink = createSystemSignalSink()
    const calls: Array<[number, string | number | undefined]> = []
    state.kill = (pid, signal) => { calls.push([pid, signal]); return true }
    expect(sink.sendPid(10, 'SIGTERM')).toEqual({ ok: true, code: null, message: null })
    expect(sink.sendGroup(20, 'SIGKILL')).toEqual({ ok: true, code: null, message: null })
    expect(calls).toEqual([[10, 'SIGTERM'], [-20, 'SIGKILL']])

    state.kill = () => { throw Object.assign(new Error('already gone'), { code: 'ESRCH' }) }
    expect(sink.sendPid(10, 'SIGTERM')).toMatchObject({ ok: true, code: 'ESRCH' })
    state.kill = () => { throw new Error('unknown failure') }
    expect(sink.sendPid(10, 'SIGTERM')).toEqual({ ok: false, code: 'UNKNOWN', message: 'unknown failure' })
    state.kill = () => { throwLiteral({}) }
    expect(sink.sendPid(10, 'SIGTERM')).toMatchObject({ ok: false, code: 'UNKNOWN' })
  })

  it('reports EPERM as alive', () => {
    state.kill = () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }) }
    expect(isPidAlive(4242)).toBe(true)
    expect(isPidAlive(0)).toBe(false)
    expect(isPidAlive(1.5)).toBe(false)
  })
})

describe('macOS native helper payloads', () => {
  beforeEach(() => {
    setPlatform('darwin')
    route('ps', args => (args.includes('command=') ? ' chrome\n' : '  17 Mon Dec  1 18:00:00 2026\n'))
  })

  it('rejects a payload whose argv, instance id or parent is unusable', () => {
    for (const payload of [
      { argv: [], instanceId: 'darwin:1:2', parentPid: 17 },
      { argv: ['chrome'], instanceId: '', parentPid: 17 },
      { argv: ['chrome'], instanceId: 'darwin:1:2', parentPid: 0 },
      { argv: ['chrome', 7], instanceId: 'darwin:1:2', parentPid: 17 },
    ]) {
      route('/usr/bin/python3', () => JSON.stringify(payload))
      const identity = createSystemProcessInspector().readIdentity(4242)
      expect(identity.argv, JSON.stringify(payload)).toBeNull()
      expect(identity.reason).toContain('native argv')
    }
  })

  it('rejects an unparseable helper payload entirely', () => {
    route('/usr/bin/python3', () => 'not json')
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity.argv).toBeNull()
    expect(identity.instanceId).toBeNull()
  })
})

describe('identity changes during inspection', () => {
  it('reports a process that disappears between the two identity samples', () => {
    setPlatform('darwin')
    route('ps', args => {
      if (args.includes('command=')) return ' chrome\n'
      return '  17 Mon Dec  1 18:00:00 2026\n'
    })
    let aliveChecks = 0
    state.kill = () => {
      aliveChecks += 1
      if (aliveChecks >= 2) throw Object.assign(new Error('gone'), { code: 'ESRCH' })
      return true
    }
    procFile('/unused', () => '')
    route('/usr/bin/python3', () => JSON.stringify({ argv: ['chrome'], instanceId: 'darwin:1:2', parentPid: 17 }))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toEqual({
      available: true,
      alive: false,
      startTime: null,
      parentPid: null,
      instanceId: null,
      argv: null,
      commandLine: null,
      reason: null,
    })
  })
})

describe('live lineage capture', () => {
  it('skips members without a strong id, with a foreign argv, or whose instance changes', () => {
    setPlatform('darwin')
    const calls = new Map<number, number>()
    const inspector = {
      isAlive: () => true,
      listGroup: () => ({ available: true, pids: [20, 30, 31, 32], reason: null }),
      listMatching: () => ({ available: true, matches: [], reason: null }),
      listeningPids: () => ({ available: true, pids: [], reason: null }),
      readIdentity(pid: number) {
        if (pid === 20) {
          return { available: true, alive: true, startTime: 'S0', parentPid: 1, instanceId: 'root', argv: ['chrome', '--user-data-dir=/tmp/profile'], commandLine: null, reason: null }
        }
        const count = (calls.get(pid) ?? 0) + 1
        calls.set(pid, count)
        if (pid === 30) return { available: true, alive: true, startTime: 'S1', parentPid: 20, instanceId: null, argv: ['helper'], commandLine: null, reason: null }
        if (pid === 31) return { available: true, alive: true, startTime: 'S2', parentPid: 20, instanceId: 'i2', argv: ['helper', '--user-data-dir=/tmp/other'], commandLine: null, reason: null }
        if (pid === 31 && count > 1) return { available: true, alive: true, startTime: 'S2', parentPid: 20, instanceId: 'i2', argv: ['helper'], commandLine: null, reason: null }
        // pid 32 changes its strong instance id between the two reads.
        return { available: true, alive: true, startTime: 'S3', parentPid: 20, instanceId: count === 1 ? 'i3' : 'i3-changed', argv: ['helper'], commandLine: null, reason: null }
      },
    }
    const ownership = new ProcessOwnership({ inspector, signalSink: createSystemSignalSink(), pgid: 20, token: '/tmp/profile' })
    ownership.adoptMain({ pid: 20, startTime: 'S0', instanceId: 'root', token: '/tmp/profile' })
    expect(ownership.snapshotVerified().map(record => record.pid)).toEqual([20])
    expect(calls.get(30)).toBe(2)
    expect(calls.get(31)).toBe(2)
    expect(calls.get(32)).toBe(3)
  })
})

describe('unsupported platforms and default ownership wiring', () => {
  it('returns no native identity on an unsupported platform', () => {
    setPlatform('freebsd')
    state.kill = () => true
    route('ps', args => (args.includes('command=') ? ' chrome\n' : '  17 Mon Dec  1 18:00:00 2026\n'))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toMatchObject({ available: true, alive: true, argv: null, instanceId: null })
    expect(identity.reason).toContain('native argv')
  })

  it('constructs ownership with the real inspector and sink and sorts descendants', () => {
    const ownership = new ProcessOwnership({ pgid: 1, token: '/tmp/p' })
    expect(ownership.inspector).toBeTypeOf('object')
    expect(ownership.adoptMain(null)).toBeNull()
    expect(ownership.adopt({ pid: 3, startTime: 'S' })).not.toBeNull()
    expect(ownership.adopt({ pid: 2, startTime: 'S' })).not.toBeNull()
    ownership.observeChild(1)
    expect(ownership.records.map(record => record.pid)).toEqual([1, 2, 3])
  })

  it('records an unobservable child identity and an unspecified member reason', () => {
    const fake = {
      readIdentity: () => ({ available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null }),
      listGroup: () => ({ available: true, pids: [90], reason: null }),
      listeniingPids: () => ({ available: true, pids: [], reason: null }),
      listeningPids: () => ({ available: true, pids: [], reason: null }),
      listMatching: () => ({ available: true, matches: [], reason: null }),
      isAlive: () => true,
    }
    const ownership = new ProcessOwnership({ inspector: fake, signalSink: createSystemSignalSink(), pgid: 90 })
    expect(ownership.observeChild(99)).toMatchObject({ startTime: null, instanceId: null })
    const decision = ownership.escalate('SIGTERM')
    expect(decision.unverifiedPids).toContain(90)
    expect(decision.warnings.join(' ')).toContain('the process could not be inspected')
  })

  it('renders a probe failure with no error message', () => {
    setPlatform('linux')
    route('ps', () => { throwLiteral('string ps failure') })
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity.reason).toContain('ps process identity failed: string ps failure')
  })
})

describe('Windows fast-path fallbacks', () => {
  /** One WMIC /format:list buffer. */
  function wmicList(rows: Array<Record<string, string | number>>): Buffer {
    const text = rows.map(row => Object.entries(row).map(([key, value]) => key + '=' + String(value)).join('\r\n')).join('\r\n\r\n')
    return Buffer.from(text + '\r\n\r\n', 'utf16le')
  }

  beforeEach(() => setPlatform('win32'))

  it('ignores an unknown WMIC key without losing the row', () => {
    const rows = parseWmicProcessList(['UnknownKey=1', 'CommandLine=x', 'ParentProcessId=1', 'ProcessId=4242', ''].join('\r\n'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ processId: 4242, commandLine: 'x' })
  })

  it('skips WMIC lines that carry no usable key/value separator', () => {
    expect(parseWmicProcessList('no equals sign\r\n=orphan value\r\n\r\n')).toEqual([])
  })

  it('falls back to CIM when the WMIC process table is empty, and parses empty command lines', () => {
    route('wmic.exe', args => {
      if (args.includes('CommandLine,ParentProcessId,ProcessId')) return wmicList([])
      return wmicList([{ CommandLine: '', ParentProcessId: 1, ProcessId: 4242 }])
    })
    route('powershell.exe', args => {
      const script = args.join(' ')
      if (script.includes('Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object')) {
        return JSON.stringify({ rows: [{ processId: 7, parentProcessId: 1, commandLine: 'seven' }] })
      }
      return JSON.stringify({ rows: [] })
    })
    expect(createSystemProcessInspector().listGroup(7)).toEqual({ available: true, pids: [7], reason: null })
  })

  /** One ntdll-probe shaped row set as the unprivileged query would emit it. */
  function ntRows(rows: Array<Record<string, unknown>>): string {
    return JSON.stringify({ rows })
  }

  /** Route only the ntdll probe; every other probe keeps the harness default. */
  function routeNt(handler: (args: string[]) => unknown): number[] {
    const counts: number[] = []
    route('powershell.exe', args => {
      counts.push(1)
      const script = args.join(' ')
      if (script.includes('NtQueryInformationProcess')) return handler(args)
      return JSON.stringify({ rows: [] })
    })
    return counts
  }

  it('reads one identity through the unprivileged ntdll probe without any WMI query', () => {
    let wmicCalls = 0
    route('wmic.exe', () => {
      wmicCalls += 1
      return wmicList([])
    })
    routeNt(() => ntRows([{ alive: true, processId: 4242, parentProcessId: 1, commandLine: 'node worker.js', creationTicks: '123456' }]))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toMatchObject({ available: true, alive: true, instanceId: 'win32:123456', parentPid: 1 })
    expect(identity.argv).toEqual(['node', 'worker.js'])
    expect(wmicCalls).toBe(0)
  })

  it('treats a successful ntdll probe without a row for the pid as authoritative', () => {
    let wmicCalls = 0
    route('wmic.exe', () => {
      wmicCalls += 1
      return wmicList([{ CommandLine: 'node wmic.js', CreationDate: '20240102030405.123456+000', ParentProcessId: 1, ProcessId: 4242 }])
    })
    routeNt(() => ntRows([{ alive: true, processId: 7, parentProcessId: 1, commandLine: 'other', creationTicks: '1' }]))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity.alive).toBe(true)
    expect(identity.instanceId).toBeNull()
    expect(identity.reason).toContain('could not be read')
    expect(wmicCalls).toBe(0)
  })

  it('falls through to WMIC when the ntdll probe itself fails', () => {
    routeNt(() => {
      throwLiteral('ntdll probe denied')
    })
    route('wmic.exe', () => wmicList([{ CommandLine: 'node wmic.js', CreationDate: '20240102030405.123456+000', ParentProcessId: 1, ProcessId: 4242 }]))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity.alive).toBe(true)
    expect(identity.instanceId).toMatch(/^win32:\d+$/)
    expect(identity.commandLine).toBe('node wmic.js')
  })

  it('enumerates the group tree from the ntdll process table without any WMI query', () => {
    let wmicCalls = 0
    route('wmic.exe', () => {
      wmicCalls += 1
      return wmicList([])
    })
    routeNt(() => ntRows([
      { alive: true, processId: 7, parentProcessId: 1, commandLine: 'root', creationTicks: '10' },
      { alive: true, processId: 8, parentProcessId: 7, commandLine: 'child', creationTicks: '11' },
      { alive: true, processId: 9, parentProcessId: 8, commandLine: 'grandchild', creationTicks: '12' },
      { alive: true, processId: 50, parentProcessId: 1, commandLine: 'foreign', creationTicks: '13' },
    ]))
    expect(createSystemProcessInspector().listGroup(7)).toEqual({ available: true, pids: [7, 8, 9], reason: null })
    expect(wmicCalls).toBe(0)
  })

  it('reads a batch of identities through CIM when the ntdll probe fails', () => {
    route('powershell.exe', args => {
      const script = args.join(' ')
      if (script.includes('NtQueryInformationProcess')) throwLiteral('ntdll probe denied')
      if (script.includes('Get-CimInstance Win32_Process')) {
        return JSON.stringify({ rows: [
          { alive: true, processId: 11, parentProcessId: 1, commandLine: 'node a.js', creationTicks: '100' },
          { alive: true, processId: 12, parentProcessId: 1, commandLine: 'node b.js', creationTicks: '200' },
          { alive: true, processId: 'not-a-number', parentProcessId: 1, commandLine: 'corrupt row', creationTicks: '300' },
        ] })
      }
      return JSON.stringify({ rows: [] })
    })
    const results = createSystemProcessInspector().readIdentities([11, 12])
    expect(results.get(11)).toMatchObject({ alive: true, instanceId: 'win32:100' })
    expect(results.get(12)).toMatchObject({ alive: true, instanceId: 'win32:200' })
  })

  it('answers a repeated identity burst inside one decision round with a single probe', () => {
    let probes = 0
    route('powershell.exe', args => {
      const script = args.join(' ')
      if (script.includes('NtQueryInformationProcess')) {
        probes += 1
        return ntRows([{ alive: true, processId: 42, parentProcessId: 1, commandLine: 'node memo.js', creationTicks: '555' }])
      }
      return JSON.stringify({ rows: [] })
    })
    const inspector = createSystemProcessInspector()
    const first = inspector.readIdentities([42])
    const second = inspector.readIdentities([42])
    expect(first.get(42)).toMatchObject({ alive: true, instanceId: 'win32:555' })
    expect(second.get(42)).toEqual(first.get(42))
    // The per-pid readIdentity path shares the same decision-round window.
    expect(inspector.readIdentity(42)).toEqual(first.get(42))
    expect(probes).toBe(1)
  })

  it('answers a repeated group enumeration inside one decision round with a single table scan', () => {
    let scans = 0
    route('powershell.exe', args => {
      const script = args.join(' ')
      if (script.includes('NtQueryInformationProcess')) {
        scans += 1
        return JSON.stringify({ rows: [
          { alive: true, processId: 7, parentProcessId: 1, commandLine: 'root', creationTicks: '10' },
          { alive: true, processId: 8, parentProcessId: 7, commandLine: 'child', creationTicks: '11' },
        ] })
      }
      return JSON.stringify({ rows: [] })
    })
    const inspector = createSystemProcessInspector()
    const first = inspector.listGroup(7)
    const second = inspector.listGroup(7)
    expect(first).toEqual({ available: true, pids: [7, 8], reason: null })
    expect(second).toEqual(first)
    expect(scans).toBe(1)
  })
})

describe('default launcher selection', () => {
  it('sanitizes an empty run label to the browser fallback', () => {
    expect(newRunId('')).toMatch(/^browser-/)
  })

  it('honours CHROME_PATH and falls back to the platform default', () => {
    const previous = process.env.CHROME_PATH
    try {
      process.env.CHROME_PATH = '/custom/chrome'
      expect(defaultChromeLauncher()).toEqual({ command: '/custom/chrome', args: [] })
      delete process.env.CHROME_PATH
      expect(defaultChromeLauncher()).toEqual({ command: DEFAULT_CHROME_PATH, args: [] })
    } finally {
      if (previous === undefined) delete process.env.CHROME_PATH
      else process.env.CHROME_PATH = previous
    }
  })
})

describe('profile argument boundaries', () => {
  /** Verify one recorded argv through ProcessOwnership with a fake inspector. */
  function verify(argv: string[] | null, token = '/tmp/profile') {
    const fake = {
      isAlive: () => true,
      readIdentity: () => ({
        available: true, alive: true, startTime: 'S1', parentPid: 1, instanceId: 'i1', argv, commandLine: null, reason: null,
      }),
      listGroup: () => ({ available: true, pids: [], reason: null }),
      listMatching: () => ({ available: true, matches: [], reason: null }),
      listeningPids: () => ({ available: true, pids: [], reason: null }),
    }
    const ownership = new ProcessOwnership({ inspector: fake, signalSink: createSystemSignalSink(), pgid: 1, token })
    ownership.adoptMain({ pid: 10, startTime: 'S1', instanceId: 'i1', token })
    return ownership.verify(10)
  }

  it('accepts both flag forms and a joined single-argument command line', () => {
    expect(verify(['chrome', '--user-data-dir=/tmp/profile']).status).toBe('verified')
    expect(verify(['chrome', '--user-data-dir', '/tmp/profile']).status).toBe('verified')
    expect(verify(['chrome --user-data-dir=/tmp/profile']).status).toBe('verified')
  })

  it('refuses ambiguous or foreign boundaries', () => {
    expect(verify([]).status).toBe('unverified')
    expect(verify(['chrome', '--user-data-dir=/tmp/profile', '--user-data-dir=/tmp/profile']).status).toBe('unverified')
    expect(verify(['chrome', '--user-data-dir', '--flag']).status).toBe('unverified')
    expect(verify(['chrome', '--', '--user-data-dir=/tmp/profile']).status).toBe('unverified')
    expect(verify(['chrome', '--user-data-dir=/tmp/other']).status).toBe('unverified')
    expect(verify(['chrome', '--user-data-dir=']).status).toBe('unverified')
    expect(verify(null).status).toBe('unverifiable')
  })
})
