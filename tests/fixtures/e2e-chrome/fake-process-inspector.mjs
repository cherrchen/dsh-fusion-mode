/**
 * Deterministic process inspector and signal sink fakes for the ownership tests.
 *
 * No real process is observed or signalled: the fake inspector keeps an
 * in-memory process/group/listener table, and the fake signal sink records every
 * signal so a test can assert that an unverified pid received none. The
 * inspector distinguishes "enumeration unavailable" from "genuinely empty".
 *
 * @module tests/fixtures/e2e-chrome/fake-process-inspector
 */

/**
 * Create one fake process inspector.
 * @param options - initial failure switches.
 * @returns the inspector plus mutators for the test.
 */
export function createFakeInspector(options = {}) {
  const processes = new Map()
  const groups = new Map()
  const listeners = new Map()
  const failures = {
    group: options.groupFailure ?? null,
    matching: options.matchingFailure ?? null,
    identity: options.identityFailure ?? null,
    listener: options.listenerFailure ?? null,
    throwOnIdentity: false,
  }
  const inspector = {
    /** Whether a pid currently exists in the fake table. */
    isAlive(pid) {
      const process = processes.get(pid)
      return process !== undefined && process.alive === true
    },
    /**
     * Read one fake process identity, or the configured failure. The argv is
     * passed through exactly as the fixture declared it — the fake never
     * derives it from the flattened commandLine.
     */
    readIdentity(pid) {
      if (failures.throwOnIdentity) throw new Error('forced identity inspection failure')
      if (failures.identity !== null) {
        return { available: false, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: failures.identity }
      }
      const process = processes.get(pid)
      if (process === undefined || process.alive !== true) {
        return { available: true, alive: false, startTime: null, parentPid: null, instanceId: null, argv: null, commandLine: null, reason: null }
      }
      return {
        available: true,
        alive: true,
        startTime: process.startTime ?? null,
        parentPid: process.parentPid ?? null,
        // The strong instance id defaults to the fixture's startTime so an
        // unchanged fixture keeps proving the same instance; an explicit
        // instanceId (including null for "not observable") is honored.
        instanceId: Object.hasOwn(process, 'instanceId') ? process.instanceId : (process.startTime ?? null),
        argv: process.argv ?? null,
        commandLine: process.commandLine ?? null,
        reason: null,
      }
    },
    /** Enumerate one fake process group, or the configured failure. */
    listGroup(pgid) {
      if (failures.group !== null) return { available: false, pids: [], reason: failures.group }
      return { available: true, pids: [...(groups.get(pgid) ?? [])], reason: null }
    },
    /** Enumerate fake processes whose command line contains the token. */
    listMatching(token) {
      if (failures.matching !== null) return { available: false, matches: [], reason: failures.matching }
      const matches = []
      for (const [pid, process] of processes) {
        if (process.alive !== true) continue
        if (typeof process.commandLine !== 'string') continue
        if (!process.commandLine.includes(token)) continue
        matches.push({ pid, commandLine: process.commandLine })
      }
      return { available: true, matches, reason: null }
    },
    /** Enumerate fake listeners of one port. */
    listeningPids(port) {
      if (failures.listener !== null) return { available: false, pids: [], reason: failures.listener }
      return { available: true, pids: [...(listeners.get(port) ?? [])], reason: null }
    },
  }
  return {
    inspector,
    setProcess(pid, process = {}) {
      processes.set(pid, { alive: true, startTime: null, commandLine: null, ...process })
    },
    removeProcess(pid) {
      processes.delete(pid)
    },
    markExited(pid) {
      const process = processes.get(pid)
      if (process !== undefined) process.alive = false
    },
    setGroup(pgid, pids) {
      groups.set(pgid, [...pids])
    },
    removeGroup(pgid) {
      groups.delete(pgid)
    },
    setListener(port, pids) {
      listeners.set(port, [...pids])
    },
    failGroup(reason) { failures.group = reason },
    failMatching(reason) { failures.matching = reason },
    failIdentity(reason) { failures.identity = reason },
    failListener(reason) { failures.listener = reason },
    throwOnIdentity(enabled) { failures.throwOnIdentity = enabled === true },
  }
}

/**
 * Create one fake signal sink.
 * @param options - onSignal(pid|pgid, signal, isGroup) side effect.
 * @returns the sink plus the recorded signals.
 */
export function createFakeSignalSink(options = {}) {
  const signals = []
  const record = (target, id, signal, isGroup) => {
    signals.push({ target, id, signal, isGroup })
    if (typeof options.onSignal === 'function') options.onSignal(id, signal, isGroup)
    return { ok: true, code: null, message: null }
  }
  return {
    signals,
    sendPid(pid, signal) {
      return record('pid', pid, signal, false)
    },
    sendGroup(pgid, signal) {
      return record('group', pgid, signal, true)
    },
  }
}
