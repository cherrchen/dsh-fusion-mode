/**
 * Python Engineering Acceptance harness for scripts/e2e/darwin-process-argv.py.
 *
 * The script reads one process's KERN_PROCARGS2 argv and its PROC_PIDTBSDINFO
 * instance identity. Branch coverage is exercised twice:
 *
 *   1. Real macOS process: a live child with controlled argv (including
 *      spaces, quotes and non-ASCII) proves the success branch end to end.
 *   2. Stub libproc/libc: `ctypes.CDLL` is replaced inside a wrapper process so
 *      each failure branch runs deterministically without a real denied PID:
 *        - invalid/absent pid                     -> sysctl size query fails
 *        - size 0 or > 4 MiB                      -> size range rejection
 *        - second sysctl fails                    -> data read rejection
 *        - proc_pidinfo short read                -> instance_info None
 *        - pid_seen mismatch / sec <= 0           -> instance_info None
 *        - identity changed between the brackets  -> exit 1
 *        - argc < 1                               -> exit 1
 *        - argv count disagrees with argc         -> exit 1
 *        - argv bytes are not valid UTF-8         -> exit 1
 *        - success                                 -> JSON argv/identity/parent
 *
 * The harness is macOS-only; the skip is the platform obligation registration
 * for the federated policy (Linux/Windows are N/A for a Darwin sysctl script).
 *
 * @module tests/engineering/m8e-eng-darwin-argv
 */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const SCRIPT = join(REPO, 'scripts', 'e2e', 'darwin-process-argv.py')
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'darwin-argv-'))
  dirs.push(dir)
  return dir
}

/** One `python3 wrapper <script> <pid> <mode>` invocation. */
function runStub(pid: number, mode: string) {
  const dir = makeDir()
  const wrapper = join(dir, 'stub.py')
  writeFileSync(wrapper, String.raw`
import ctypes, struct, sys

script, pid_text, mode = sys.argv[1], sys.argv[2], sys.argv[3]
pid = int(pid_text)
state = {'calls': 0, 'size': None}

def instance(sec=1700000000, usec=42, pid_seen=pid, ppid=7):
    info = ctypes.create_string_buffer(136)
    struct.pack_into('=II', info, 12, pid_seen, ppid)
    struct.pack_into('=QQ', info, 120, sec, usec)
    return info

def encode_argc_args(argv):
    raw = struct.pack('=i', len(argv))
    body = b'\0'.join(argv) + b'\0'
    return raw + b'/bin/node\0' + b'\0' * 3 + body

class FakeLibc:
    def sysctl(self, mib, mib_len, buf, size_ref, newp, newlen):
        if mode == 'size-fail':
            return -1
        if mode == 'size-too-small':
            state['size'] = 4
            size_ref._obj.value = 4
            return 0
        if mode == 'size-too-large':
            state['size'] = 4 * 1024 * 1024 + 1
            size_ref._obj.value = state['size']
            return 0
        if mode == 'second-fail':
            if buf is None:
                state['size'] = 64
                size_ref._obj.value = 64
                return 0
            return -1
        data = state.get('data')
        if data is None:
            data = encode_argc_args([b'/bin/node', b'--flag'])
        if buf is None:
            state['size'] = len(data)
            size_ref._obj.value = len(data)
            return 0
        ctypes.memmove(buf, data, len(data))
        return 0

class FakeLibproc:
    def proc_pidinfo(self, pid_arg, flavor, arg, info, size):
        state['calls'] += 1
        if mode == 'short-read':
            return 0
        if mode == 'pid-mismatch':
            ctypes.memmove(info, instance(pid_seen=pid + 1), 136)
            return 136
        if mode == 'zero-start':
            ctypes.memmove(info, instance(sec=0), 136)
            return 136
        if mode == 'identity-change':
            ctypes.memmove(info, instance(sec=1700000000 + state['calls']), 136)
            return 136
        ctypes.memmove(info, instance(), 136)
        return 136

def fake_cdll(name, *args, **kwargs):
    if name and 'libproc' in name:
        return FakeLibproc()
    return FakeLibc()

ctypes.CDLL = fake_cdll

if mode.startswith('args-'):
    if mode == 'args-empty':
        state['data'] = encode_argc_args([])
        state['data'] = struct.pack('=i', 0) + b'/bin/node\0' + b'\0' * 3
    elif mode == 'args-count':
        state['data'] = struct.pack('=i', 3) + b'/bin/node\0' + b'\0' * 3 + b'a\0b\0'
    elif mode == 'args-utf8':
        state['data'] = encode_argc_args([b'/bin/node', b'bad-\xff'])
    elif mode == 'args-no-null':
        state['data'] = struct.pack('=i', 1) + b'/bin/node\0' + b'\0' * 3 + b'a'

sys.argv = [script, pid_text]
exec(compile(open(script, 'rb').read(), script, 'exec'), {'__name__': '__main__'})
`)
  return spawnSync('python3', [wrapper, SCRIPT, String(pid), mode], { encoding: 'utf8' })
}

describe.skipIf(process.platform !== 'darwin')('darwin-process-argv.py', () => {
  it('reads the real argv boundaries and instance identity of a live process', async () => {
    const { spawn } = await import('node:child_process')
    const { once } = await import('node:events')
    const args = ['--user-data-dir=/tmp/a b', "quote'\"inside", 'unicode-✓-🚀', '--', 'tail']
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', ...args], { stdio: 'ignore' })
    try {
      const pid = child.pid
      if (pid === undefined) throw new Error('child has no pid')
      // Give exec a moment to replace the process image with argv intact.
      await new Promise(resolve => setTimeout(resolve, 50))
      const result = spawnSync('python3', [SCRIPT, String(pid)], { encoding: 'utf8' })
      expect(result.status, result.stderr).toBe(0)
      const parsed = JSON.parse(result.stdout)
      expect(parsed.argv).toEqual([process.execPath, '-e', 'setTimeout(() => {}, 60000)', '--', ...args])
      expect(parsed.instanceId).toMatch(/^darwin:\d+:\d+$/)
      expect(parsed.parentPid).toBe(process.pid)
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.kill('SIGKILL')
        await exited
      }
    }
  })

  it('refuses an invalid pid and a pid that cannot be read', () => {
    for (const mode of ['size-fail', 'size-too-small', 'size-too-large', 'second-fail', 'short-read', 'pid-mismatch', 'zero-start', 'identity-change']) {
      const result = runStub(4242, mode)
      expect(result.status, mode + ': ' + result.stderr).toBe(1)
      expect(result.stdout).toBe('')
    }
  })

  it('refuses an absent argc, an argv count mismatch and invalid UTF-8', () => {
    for (const mode of ['args-empty', 'args-count', 'args-utf8', 'args-no-null']) {
      const result = runStub(4242, mode)
      expect(result.status, mode + ': ' + result.stderr).toBe(1)
    }
  })

  it('emits the argv and identity through the stubbed sysctl/libproc contract', () => {
    const result = runStub(4242, 'success')
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({
      argv: ['/bin/node', '--flag'],
      instanceId: 'darwin:1700000000:42',
      parentPid: 7,
    })
  })

  it('keeps the script source stable enough to prove the documented contract', () => {
    const source = readFileSync(SCRIPT, 'utf8')
    expect(source).toContain('KERN_PROCARGS2')
    expect(source).toContain('PROC_PIDTBSDINFO')
    expect(source).toContain('instanceId')
  })
})
