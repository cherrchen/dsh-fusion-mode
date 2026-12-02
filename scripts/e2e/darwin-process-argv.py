"""Read the native argv boundaries and instance identity for one macOS process (E2E only)."""
import ctypes
import json
import struct
import sys

libc = ctypes.CDLL(None, use_errno=True)
libproc = ctypes.CDLL('/usr/lib/libproc.dylib')
pid = int(sys.argv[1])


def instance_info():
    """Read proc_bsdinfo: (pid, ppid, start_sec, start_usec) or None."""
    info = ctypes.create_string_buffer(136)
    result = libproc.proc_pidinfo(pid, 3, ctypes.c_uint64(0), info, len(info))  # PROC_PIDTBSDINFO
    if result != 136:
        return None
    pid_seen, ppid = struct.unpack_from('=II', info.raw, 12)
    sec, usec = struct.unpack_from('=QQ', info.raw, 120)
    if pid_seen != pid or sec <= 0:
        return None
    return (pid_seen, ppid, sec, usec)


before = instance_info()
mib = (ctypes.c_int * 3)(1, 49, pid)  # CTL_KERN, KERN_PROCARGS2, pid
size = ctypes.c_size_t(0)
if libc.sysctl(mib, 3, None, ctypes.byref(size), None, 0) != 0 or not 4 < size.value <= 4 * 1024 * 1024:
    sys.exit(1)
buf = ctypes.create_string_buffer(size.value)
if libc.sysctl(mib, 3, buf, ctypes.byref(size), None, 0) != 0:
    sys.exit(1)
after = instance_info()
if before is None or before != after:
    sys.exit(1)
raw = buf.raw[:size.value]
argc = struct.unpack_from('=i', raw)[0]
end = raw.index(b'\0', 4)
argv = raw[end + 1:].lstrip(b'\0').split(b'\0', argc)
if argc < 1 or len(argv) != argc + 1:
    sys.exit(1)
print(json.dumps({
    'argv': [arg.decode('utf-8', errors='strict') for arg in argv[:argc]],
    'instanceId': 'darwin:' + str(before[2]) + ':' + str(before[3]),
    'parentPid': before[1],
}))
