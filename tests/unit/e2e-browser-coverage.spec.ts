/**
 * Coverage for the portable Windows/macOS process-inspection paths of the
 * managed E2E browser helper.
 *
 * The child-process boundary is mocked: every probe observes canned WMIC,
 * PowerShell CIM, netstat and ps output, so the parsers and their rejection
 * paths run in-process on any host platform without touching real Windows or
 * signalling a real process. The two spec files under `tests/unit/e2e-browser-lifecycle`
 * and `e2e-process-ownership` keep the real-fixture lifecycle evidence.
 *
 * @module tests/unit/e2e-browser-coverage
 */

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Mutable probe routes; the mock never falls through to a real command. */
const probe = vi.hoisted(() => ({
  routes: new Map<string, (args: string[], options: { encoding?: unknown }) => unknown>(),
  calls: [] as Array<{ command: string; args: string[] }>,
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const missing = (command: string) => {
    const error: Error & { code?: string } = new Error(command + ' is not installed')
    error.code = 'ENOENT'
    return error
  }
  return {
    ...actual,
    execFileSync(command: string, args: string[], options: { encoding?: unknown } = {}) {
      probe.calls.push({ command, args: [...args] })
      const route = probe.routes.get(command)
      if (route === undefined) throw missing(command)
      return route(args, options)
    },
  }
})

import {
  DEFAULT_CHROME_PATH,
  createSystemProcessInspector,
  decodeWmicOutput,
  parseWmicProcessList,
  parseWindowsNetstatTcpListeners,
  windowsCimDateTimeTicks,
} from '../../scripts/e2e/browser.mjs'

const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')!

/** Override the runtime platform for one case. */
function setPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value, configurable: true, enumerable: true })
}

/** Make isPidAlive treat every positive pid as alive / dead. */
let killMode: 'alive' | 'denied' = 'alive'

beforeEach(() => {
  probe.routes.clear()
  probe.calls.length = 0
  killMode = 'alive'
  vi.spyOn(process, 'kill').mockImplementation(((pid: number) => {
    if (killMode === 'denied') {
      const error: Error & { code?: string } = new Error('kill ' + String(pid) + ' failed')
      error.code = 'ESRCH'
      throw error
    }
    return true
  }) as typeof process.kill)
})

afterEach(() => {
  vi.restoreAllMocks()
  probe.routes.clear()
  probe.calls.length = 0
  Object.defineProperty(process, 'platform', platformDescriptor)
})

afterAll(() => {
  Object.defineProperty(process, 'platform', platformDescriptor)
})

/** Register one canned probe result. */
function route(command: string, handler: (args: string[], options: { encoding?: unknown }) => unknown): void {
  probe.routes.set(command, handler)
}

/** Register one probe that fails like a missing or denied executable. */
function failRoute(command: string, code: 'ENOENT' | 'EPERM' | 'EACCES' = 'ENOENT'): void {
  probe.routes.set(command, () => {
    const error: Error & { code?: string } = new Error(command + ' failed')
    error.code = code
    throw error
  })
}

/** One WMIC-style /format:list buffer (UTF-16LE, no BOM). */
function wmicList(rows: Array<Record<string, string | number>>): Buffer {
  const text = rows
    .map(row => Object.entries(row).map(([key, value]) => key + '=' + String(value)).join('\r\n'))
    .join('\r\n\r\n')
  return Buffer.from(text + '\r\n\r\n', 'utf16le')
}

/** The PowerShell script text of one captured -Command invocation. */
function scriptOf(args: string[]): string {
  const index = args.indexOf('-Command')
  return index >= 0 ? String(args[index + 1] ?? '') : ''
}

/** Route PowerShell by the script it is asked to run. */
function routePowerShell(handlers: {
  batch?: (script: string) => unknown
  single?: (script: string) => unknown
  table?: (script: string) => unknown
  listeners?: (script: string) => unknown
}): void {
  route('powershell.exe', (args) => {
    const script = scriptOf(args)
    if (script.includes('Get-NetTCPConnection')) return handlers.listeners?.(script)
    if (script.includes('Select-Object -First 1')) return handlers.single?.(script)
    if (script.includes('Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object')) return handlers.table?.(script)
    return handlers.batch?.(script)
  })
}

/** One mocked "ps -o ppid=,lstart=" identity line. */
const IDENTITY_LINE = '    1 Mon Dec  1 18:00:00 2026\n'

describe('platform launcher defaults', () => {
  it('selects the conventional Chrome executable for every platform', async () => {
    const host = process.platform
    const selected = new Map<string, string>()
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      setPlatform(platform)
      vi.resetModules()
      const fresh = await import('../../scripts/e2e/browser.mjs')
      selected.set(platform, fresh.DEFAULT_CHROME_PATH)
    }
    expect(selected.get('win32')).toBe('C:\\devin\\chrome\\chrome-win64\\chrome.exe')
    expect(selected.get('linux')).toBe('/usr/bin/google-chrome')
    expect(selected.get('darwin')).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    expect(DEFAULT_CHROME_PATH).toBe(selected.get(host))
  })
})

describe('WMIC decoding and list parsing', () => {
  it('decodes string, UTF-16LE and UTF-8 WMIC output', () => {
    expect(decodeWmicOutput('\uFEFFCommandLine=x\r\n')).toBe('CommandLine=x\r\n')
    expect(decodeWmicOutput(Buffer.from('\uFEFFProcessId=1', 'utf16le'))).toBe('ProcessId=1')
    expect(decodeWmicOutput(Buffer.from('ProcessId=1\r\n', 'utf16le'))).toBe('ProcessId=1\r\n')
    expect(decodeWmicOutput(Buffer.from('ProcessId=1\n', 'utf8'))).toBe('ProcessId=1\n')
    expect(decodeWmicOutput(Buffer.from([0xff, 0x61, 0x62]))).toBeTypeOf('string')
    expect(decodeWmicOutput(42)).toBe('42')
    expect(decodeWmicOutput(null)).toBe('')
    expect(decodeWmicOutput(undefined)).toBe('')
  })

  it('parses WMIC list rows and rejects rows without a usable process id', () => {
    const output = [
      'CommandLine=chrome.exe --user-data-dir=/tmp/p',
      'CreationDate=20260101120000.123456+480',
      'ParentProcessId=1',
      'ProcessId=4242',
      '',
      'CommandLine=',
      'ParentProcessId=0',
      'ProcessId=4243',
      '',
      'CommandLine=missing creation date',
      'ParentProcessId=1',
      'ProcessId=4244',
      '',
      'no equals sign here',
      '=orphan value',
      'ProcessId=not-a-number',
      '',
    ].join('\r\n')
    const rows = parseWmicProcessList(output)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      alive: true,
      processId: 4242,
      parentProcessId: 1,
      commandLine: 'chrome.exe --user-data-dir=/tmp/p',
    })
    expect(rows[0].creationTicks).toMatch(/^\d+$/)
    expect(rows[1]).toMatchObject({ processId: 4243, parentProcessId: 0, commandLine: null })
    expect(rows[1].creationTicks).toBeUndefined()
    expect(rows[2].processId).toBe(4244)
    expect(rows[2].creationTicks).toBeUndefined()
  })

  it('converts WMI CIM datetimes and rejects malformed values', () => {
    expect(windowsCimDateTimeTicks('20260101120000.123456+480')).toMatch(/^\d+$/)
    expect(windowsCimDateTimeTicks('20260101120000.123456-000')).toMatch(/^\d+$/)
    expect(windowsCimDateTimeTicks('2026-01-01')).toBeNull()
    expect(windowsCimDateTimeTicks(null)).toBeNull()
    expect(windowsCimDateTimeTicks(undefined)).toBeNull()
  })

  it('parses netstat TCP listeners from numeric rows and rejects malformed ones', () => {
    const output = [
      '  Proto  Local Address          Foreign Address        State           PID',
      '  TCP    127.0.0.1:9222         0.0.0.0:0              LISTENING       4242',
      '  TCP    127.0.0.1:9222         127.0.0.1:50000        ESTABLISHED     4243',
      '  TCP    0.0.0.0:80             0.0.0.0:0              LISTENING       4244',
      '  TCP    [::1]:9222             [::]:0                 LISTENING       4246',
      '  TCP    [::1]:9222             [::]:0                 LISTENING       4242',
      '  garbage',
      '  TCP    127.0.0.1              127.0.0.1:0            LISTENING       4245',
      '  TCP    127.0.0.1:9222         0.0.0.0:0              LISTENING       0',
      '  UDP    127.0.0.1:9222         0.0.0.0:0              LISTENING       4247',
    ].join('\r\n')
    const listeners = parseWindowsNetstatTcpListeners(output, 9222)
    expect(listeners.parseableRows).toBe(4)
    expect(listeners.pids).toEqual([4242, 4246])
    expect(parseWindowsNetstatTcpListeners('', 9222)).toEqual({ parseableRows: 0, pids: [] })
  })
})

describe('Windows process inspection', () => {
  beforeEach(() => {
    setPlatform('win32')
  })

  it('reads one native Windows identity through WMIC', () => {
    const pid = 4242
    route('wmic.exe', () => wmicList([{
      CommandLine: 'chrome.exe --headless --user-data-dir=/tmp/profile',
      CreationDate: '20260101120000.123456+480',
      ParentProcessId: 1,
      ProcessId: pid,
    }]))
    const identity = createSystemProcessInspector().readIdentity(pid)
    expect(identity).toMatchObject({
      available: true,
      alive: true,
      parentPid: 1,
      commandLine: 'chrome.exe --headless --user-data-dir=/tmp/profile',
      reason: null,
    })
    expect(identity.instanceId).toMatch(/^win32:\d+$/)
    expect(identity.startTime).toBe(identity.instanceId.slice('win32:'.length))
    expect(identity.argv).toEqual(['chrome.exe', '--headless', '--user-data-dir=/tmp/profile'])
  })

  it('rescues a WMIC row whose command line is empty with an explicit reason', () => {
    route('wmic.exe', () => wmicList([{
      CommandLine: '',
      CreationDate: '20260101120000.000000+000',
      ParentProcessId: 1,
      ProcessId: 4242,
    }]))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toMatchObject({ available: true, alive: true, argv: null })
    expect(identity.reason).toContain('native argv')
  })

  it('reports a proven-gone Windows pid without probing it', () => {
    killMode = 'denied'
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
    expect(probe.calls).toEqual([])
  })

  it('rejects WMIC output without parseable rows and falls back to CIM rows', () => {
    route('wmic.exe', () => Buffer.from('nothing to parse\r\n', 'utf8'))
    routePowerShell({ single: () => JSON.stringify({ alive: true, stable: true, processId: 4242, parentProcessId: 1, commandLine: 'a --flag', creationTicks: '123' }) })
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toMatchObject({ alive: true, parentPid: 1, instanceId: 'win32:123', argv: ['a', '--flag'], reason: null })
  })

  it('reports a Windows identity that neither WMIC nor CIM could provide', () => {
    failRoute('wmic.exe')
    routePowerShell({ single: () => 'not-json' })
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toMatchObject({ available: true, alive: true, startTime: null, instanceId: null, argv: null })
    expect(identity.reason).toContain('Windows process identity could not be read')
  })

  it('reads a batch of Windows identities with one shared CIM query', () => {
    failRoute('wmic.exe')
    routePowerShell({
      batch: () => JSON.stringify({
        rows: [
          { alive: true, processId: 10, parentProcessId: 1, commandLine: 'one --user-data-dir=/tmp/p', creationTicks: '111' },
          { alive: true, processId: 11, parentProcessId: 10, commandLine: '', creationTicks: '222' },
          { alive: true, processId: 12, parentProcessId: 10, commandLine: 'three', creationTicks: '333' },
          { alive: false, processId: 13, parentProcessId: 10, commandLine: 'four', creationTicks: '444' },
          { alive: true, processId: 'bad', parentProcessId: 10, commandLine: 'five', creationTicks: '555' },
          { alive: true, processId: 14, parentProcessId: 10, commandLine: 'six' },
          { alive: true, processId: 15, parentProcessId: 0, commandLine: 'seven', creationTicks: '666' },
          { alive: true, processId: 16, parentProcessId: 10, commandLine: '   ', creationTicks: '777' },
        ],
      }),
    })
    const identities = createSystemProcessInspector().readIdentities([10, 11, 12, 13, 14, 15, 16, 10, -1])
    expect([...identities.keys()]).toEqual([10, 11, 12, 13, 14, 15, 16])
    expect(identities.get(16)).toMatchObject({ alive: true, argv: null, instanceId: 'win32:777' })
    expect(identities.get(16).reason).toContain('native argv')
    expect(identities.get(10)).toMatchObject({ alive: true, instanceId: 'win32:111', argv: ['one', '--user-data-dir=/tmp/p'] })
    expect(identities.get(11)).toMatchObject({ alive: true, argv: null })
    expect(identities.get(11).reason).toContain('native argv')
    expect(identities.get(12)).toMatchObject({ alive: true, argv: ['three'], commandLine: 'three' })
    expect(identities.get(13)).toMatchObject({ alive: true, startTime: null, argv: null })
    expect(identities.get(14)).toMatchObject({ alive: true, startTime: null, instanceId: null })
    expect(identities.get(15)).toMatchObject({ alive: true, startTime: null, instanceId: null, parentPid: null })
  })

  it('reports an unavailable batched CIM query for every requested pid', () => {
    failRoute('wmic.exe')
    failRoute('powershell.exe', 'EPERM')
    const identities = createSystemProcessInspector().readIdentities([20, 21])
    expect([...identities.keys()]).toEqual([20, 21])
    for (const identity of identities.values()) {
      expect(identity).toMatchObject({ available: false, alive: false, reason: expect.stringMatching(/PowerShell|not permitted/) })
    }
  })

  it('parses quoted Windows command lines by C-runtime rules', () => {
    const cases: Array<[string, string[] | null]> = [
      ['plain args\twith-tab', ['plain', 'args', 'with-tab']],
      ['   leading spaces', ['leading', 'spaces']],
      ['   ', null],
      [String.raw`"C:\Program Files\chrome.exe" --flag="a b"`, ['C:\\Program Files\\chrome.exe', '--flag=a b']],
      [String.raw`odd=\"quote`, ['odd="quote']],
      [String.raw`"x""y"`, ['x"y']],
      [String.raw`"C:\Temp\\" --next`, ['C:\\Temp\\', '--next']],
    ]
    for (const [commandLine, expected] of cases) {
      route('wmic.exe', () => wmicList([{
        CommandLine: commandLine,
        CreationDate: '20260101120000.000000+000',
        ParentProcessId: 1,
        ProcessId: 4242,
      }]))
      const identity = createSystemProcessInspector().readIdentity(4242)
      if (expected === null) {
        expect(identity.argv, commandLine).toBeNull()
      } else {
        expect(identity.argv, commandLine).toEqual(expected)
      }
    }
  })

  it('reads a batch of identities from WMIC without falling back', () => {
    route('wmic.exe', () => wmicList([
      { CommandLine: 'one --flag', CreationDate: '20260101120000.000000+000', ParentProcessId: 1, ProcessId: 30 },
      { CommandLine: 'two', CreationDate: '20260101120000.000000+000', ParentProcessId: 30, ProcessId: 31 },
    ]))
    const identities = createSystemProcessInspector().readIdentities([30, 31])
    expect([...identities.keys()]).toEqual([30, 31])
    expect(identities.get(30)).toMatchObject({ alive: true, parentPid: 1, argv: ['one', '--flag'] })
    expect(identities.get(31)).toMatchObject({ alive: true, parentPid: 30, argv: ['two'] })
  })

  it('reports a WMIC batch row that does not name the requested pid', () => {
    route('wmic.exe', () => wmicList([
      { CommandLine: 'other', CreationDate: '20260101120000.000000+000', ParentProcessId: 1, ProcessId: 9999 },
    ]))
    const identity = createSystemProcessInspector().readIdentity(4242)
    expect(identity).toMatchObject({ available: true, alive: true, instanceId: null, argv: null })
    expect(identity.reason).toContain('Windows process identity could not be read')
  })

  it('reports a dead Windows pid in a batched identity query', () => {
    killMode = 'denied'
    route('wmic.exe', () => wmicList([]))
    const identities = createSystemProcessInspector().readIdentities([4242])
    expect(identities.get(4242)).toEqual({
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

  it('reports a CIM batch payload without rows', () => {
    failRoute('wmic.exe')
    routePowerShell({ batch: () => JSON.stringify({ rows: 'not-an-array' }) })
    const identities = createSystemProcessInspector().readIdentities([40])
    expect(identities.get(40)).toMatchObject({ available: false, alive: false, reason: 'Windows batched process identity query failed' })
  })

  it('lists a Windows process group from the persistent parent links', () => {
    route('wmic.exe', args => {
      if (args.includes('CommandLine,ParentProcessId,ProcessId') && !args.includes('CreationDate')) {
        return wmicList([
          { CommandLine: 'root', ParentProcessId: 1, ProcessId: 100 },
          { CommandLine: 'child', ParentProcessId: 100, ProcessId: 200 },
          { CommandLine: 'grandchild', ParentProcessId: 200, ProcessId: 300 },
          { CommandLine: 'foreign', ParentProcessId: 999, ProcessId: 400 },
        ])
      }
      return wmicList([{ CommandLine: 'root', CreationDate: '1', ParentProcessId: 1, ProcessId: 100 }])
    })
    const group = createSystemProcessInspector().listGroup(100)
    expect(group).toEqual({ available: true, pids: [100, 200, 300], reason: null })
  })

  it('lists a Windows process group through the CIM fallback and reports unavailable tables', () => {
    failRoute('wmic.exe')
    routePowerShell({ table: () => JSON.stringify({ rows: [{ processId: 100, parentProcessId: 1, commandLine: 'root' }] }) })
    expect(createSystemProcessInspector().listGroup(100)).toEqual({ available: true, pids: [100], reason: null })

    failRoute('powershell.exe', 'EACCES')
    const unavailable = createSystemProcessInspector().listGroup(100)
    expect(unavailable.available).toBe(false)
    expect(unavailable.pids).toEqual([])
    expect(unavailable.reason).toContain('not permitted')

    routePowerShell({ table: () => JSON.stringify({ rows: null }) })
    const inspector = createSystemProcessInspector()
    const reason = 'Windows process table response did not contain rows'
    expect(inspector.listGroup(100)).toEqual({ available: false, pids: [], reason })
    expect(inspector.listMatching('run-token')).toEqual({ available: false, matches: [], reason })
  })

  it('matches Windows command lines by literal token', () => {
    failRoute('wmic.exe')
    routePowerShell({
      table: () => JSON.stringify({
        rows: [
          { processId: 100, parentProcessId: 1, commandLine: 'root --user-data-dir=run-token' },
          { processId: 101, parentProcessId: 1, commandLine: 'other' },
          { processId: 102, parentProcessId: 1, commandLine: null },
          { processId: 'bad', parentProcessId: 1, commandLine: 'root --user-data-dir=run-token' },
        ],
      }),
    })
    const matches = createSystemProcessInspector().listMatching('run-token')
    expect(matches).toEqual({ available: true, matches: [{ pid: 100, commandLine: 'root --user-data-dir=run-token' }], reason: null })
    expect(createSystemProcessInspector().listMatching('')).toMatchObject({ available: false, matches: [] })

    failRoute('powershell.exe', 'EACCES')
    const unavailable = createSystemProcessInspector().listMatching('run-token')
    expect(unavailable.available).toBe(false)
    expect(unavailable.matches).toEqual([])
    expect(unavailable.reason).toContain('not permitted')
  })

  it('enumerates Windows listeners from netstat before the CIM fallback', () => {
    route('netstat.exe', () => [
      '  TCP    127.0.0.1:9222         0.0.0.0:0              LISTENING       4242',
      '  TCP    127.0.0.1:9222         127.0.0.1:50000        ESTABLISHED     4243',
      '  TCP    [::1]:9222             [::]:0                 LISTENING       4246',
    ].join('\r\n'))
    expect(createSystemProcessInspector().listeningPids(9222)).toEqual({ available: true, pids: [4242, 4246], reason: null })

    route('netstat.exe', () => 'nothing parseable\r\n')
    routePowerShell({ listeners: () => JSON.stringify({ ok: true, pids: [7, '7', '8', 0, -2, 'x'] }) })
    expect(createSystemProcessInspector().listeningPids(9222)).toEqual({ available: true, pids: [7, 8], reason: null })
  })

  it('reports Windows listener enumeration failures instead of an empty set', () => {
    for (const port of [-1, 0, 70000, 1.5, Number.NaN]) {
      expect(createSystemProcessInspector().listeningPids(port as number)).toMatchObject({ available: false, pids: [] })
    }
    failRoute('netstat.exe')
    routePowerShell({ listeners: () => JSON.stringify({ ok: false, error: 'access denied' }) })
    expect(createSystemProcessInspector().listeningPids(9222)).toMatchObject({ available: false, reason: 'access denied' })

    routePowerShell({ listeners: () => 'not-json' })
    expect(createSystemProcessInspector().listeningPids(9222)).toMatchObject({ available: false, reason: expect.stringContaining('parseable JSON') })

    route('netstat.exe', () => 'nothing parseable\r\n')
    routePowerShell({ listeners: () => JSON.stringify({ ok: false }) })
    expect(createSystemProcessInspector().listeningPids(9222)).toMatchObject({ available: false, reason: 'Get-NetTCPConnection failed' })

    routePowerShell({ listeners: () => JSON.stringify({ ok: true }) })
    expect(createSystemProcessInspector().listeningPids(9222)).toEqual({ available: true, pids: [], reason: null })
  })
})

describe('macOS process identity fallbacks', () => {
  beforeEach(() => {
    setPlatform('darwin')
    route('ps', (args) => {
      if (args.includes('command=')) return ' /usr/bin/chrome --headless\n'
      return IDENTITY_LINE
    })
  })

  it('refuses a native argv whose parent disagrees with the ps identity sample', () => {
    route('/usr/bin/python3', () => JSON.stringify({ argv: ['chrome', '--headless'], instanceId: 'darwin:1:2', parentPid: 2 }))
    const identity = createSystemProcessInspector().readIdentity(1234)
    expect(identity).toMatchObject({ alive: true, startTime: 'Mon Dec  1 18:00:00 2026', parentPid: 1, argv: null, instanceId: null })
    expect(identity.reason).toContain('native process parent')
    expect(identity.reason).toContain('native argv')
    expect(identity.commandLine).toBe('/usr/bin/chrome --headless')
  })

  it('keeps a proven native argv across a stable identity bracket', () => {
    route('/usr/bin/python3', () => JSON.stringify({ argv: ['chrome', '--user-data-dir=/tmp/p'], instanceId: 'darwin:1:2', parentPid: 1 }))
    const identity = createSystemProcessInspector().readIdentity(1234)
    expect(identity).toMatchObject({ alive: true, parentPid: 1, argv: ['chrome', '--user-data-dir=/tmp/p'], instanceId: 'darwin:1:2', reason: null })
    expect(identity.commandLine).toBe('/usr/bin/chrome --headless')
  })

  it('reports an unavailable ps command line without discarding the native argv', () => {
    route('ps', (args) => {
      if (args.includes('command=')) {
        const error: Error & { code?: string } = new Error('ps denied')
        error.code = 'EPERM'
        throw error
      }
      return IDENTITY_LINE
    })
    route('/usr/bin/python3', () => JSON.stringify({ argv: ['chrome'], instanceId: 'darwin:1:2', parentPid: 1 }))
    const identity = createSystemProcessInspector().readIdentity(1234)
    expect(identity.commandLine).toBeNull()
    expect(identity.argv).toEqual(['chrome'])
    expect(identity.reason).toContain('ps command line is not permitted')
  })

  it('rejects an unparseable native helper payload instead of trusting it', () => {
    route('/usr/bin/python3', () => 'not-json')
    const identity = createSystemProcessInspector().readIdentity(1234)
    expect(identity).toMatchObject({ alive: true, instanceId: null, argv: null })
    expect(identity.reason).toContain('native argv')
  })
})
