/**
 * Managed Chrome and managed Host lifecycle for the E2E tiers.
 *
 * Every real browser this repository starts is owned by exactly one
 * ManagedBrowser: a unique Run ID, a unique temporary user-data-dir, a
 * kernel-assigned DevTools port discovered through DevToolsActivePort, and a
 * process group created by spawn({ detached: true }). Disposal is graceful
 * first (CDP Browser.close), then a bounded SIGTERM and SIGKILL escalation on
 * that exact process group, and it always ends with positive evidence: the main
 * process exited, the process group is empty, the CDP endpoint no longer serves
 * this browser's WebSocket path, and this run's profile directory is gone.
 *
 * The parent runner owns the browser and hands its verified endpoint to a
 * driver child (FUSION_E2E_BROWSER_ENDPOINT + FUSION_E2E_BROWSER_LEASE); the
 * driver only attaches. A run-scoped lease registry makes a driver that dies
 * abnormally, and even a parent killed with SIGKILL, recoverable: the next run
 * or reap-browsers.mjs proves ownership from the lease (Run ID marker,
 * --user-data-dir command line, recorded process identity, process group,
 * DevToolsActivePort) before it signals anything, and only reports
 * unverifiable leftovers.
 *
 * Ownership is a process *instance*, never a numeric pid. Every process record
 * stores the pid together with the identity the platform exposed when it was
 * observed: the creation time from `ps -o lstart=` when available and the Run
 * ID/profile marker that must appear in the command line. The identity is
 * re-verified before every TERM/KILL escalation, and a record whose identity
 * cannot be re-proven is never signalled. A record that only carries a pid (for
 * example a historical lease written before identity snapshots existed) is
 * treated as unproven, not as ownership.
 *
 * Cleanup reports an explicit outcome. Only CleanupOutcome.VERIFIED_CLEAN may
 * delete ownership material (lease, profile directory, run directory); RESIDUAL,
 * UNVERIFIABLE and CLEANUP_ERROR preserve the minimal ownership proof and the
 * diagnostic so a later re-verified reap can finish the job.
 *
 * Safety: no name matching, no killall/pkill, no signalling outside the process
 * group this run created or a record whose instance identity was re-verified. A
 * foreign listener or a foreign process is never terminated, only reported.
 *
 * @module scripts/e2e/browser
 */

import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, connect as connectTcp } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { CdpSession } from './cdp.mjs'

/** Default Chrome executable on macOS. */
export const DEFAULT_CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** Environment variable naming the run registry root (defaults under tmpdir). */
export const REGISTRY_ROOT_ENV = 'FUSION_E2E_REGISTRY_ROOT'
/** Environment variable naming the Chrome profile root (defaults under tmpdir). */
export const CHROME_ROOT_ENV = 'FUSION_E2E_CHROME_ROOT'
/** Environment variable carrying the verified CDP endpoint to a driver child. */
export const ENDPOINT_ENV = 'FUSION_E2E_BROWSER_ENDPOINT'
/** Environment variable carrying the ownership lease path to a driver child. */
export const LEASE_ENV = 'FUSION_E2E_BROWSER_LEASE'
/** Environment variable carrying the browser Run ID to a driver child. */
export const BROWSER_RUN_ID_ENV = 'FUSION_E2E_BROWSER_RUN_ID'
/** Environment variable carrying the parent run ID to a driver child. */
export const RUN_ID_ENV = 'FUSION_E2E_ROOT_RUN_ID'
/** Environment variable carrying the parent run directory to a driver child. */
export const RUN_DIR_ENV = 'FUSION_E2E_ROOT_RUN_DIR'
/** Environment variable carrying the parent process id to a driver child. */
export const OWNER_PID_ENV = 'FUSION_E2E_OWNER_PID'

const OWNER_MARKER = '.fusion-e2e-owner.json'
const LEASE_SUFFIX = '.lease.json'
const LEASE_SCHEMA_VERSION = 2
const DIAGNOSTIC_LIMIT = 16 * 1024
const REGEXP_SPECIALS = '[]{}()<>*+?.^$|\\'

/** Error raised when a browser could not be launched or its endpoint verified. */
export class BrowserLaunchError extends Error {
  /**
   * @param message - human-readable reason.
   * @param details - bounded launch details, including any cleanup report.
   */
  constructor(message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'BrowserLaunchError'
    this.details = details
  }
}

/** Error raised when a cleanup could not prove that the owned browser is gone. */
export class BrowserCleanupError extends Error {
  /**
   * @param message - human-readable reason.
   * @param report - the cleanup report proving which guarantee failed.
   */
  constructor(message, report) {
    super(message)
    this.name = 'BrowserCleanupError'
    this.report = report
  }
}

/** Sleep helper. */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** One bounded stdout/stderr tail for diagnostics. */
class BoundedTail {
  #text = ''

  /** Append one chunk, keeping only the newest bytes. */
  push(chunk) {
    this.#text = (this.#text + String(chunk)).slice(-DIAGNOSTIC_LIMIT)
  }

  /** Return at most limit trailing characters. */
  tail(limit = 2048) {
    return this.#text.slice(-limit)
  }

  /** Return the whole bounded tail. */
  get text() {
    return this.#text
  }
}

// ---------------------------------------------------------------------------
// Cleanup outcomes

/**
 * Cleanup outcome of one owned resource release.
 *
 * Only `VERIFIED_CLEAN` may delete ownership material (lease, profile directory
 * and run directory). Every other outcome preserves the minimal proof and the
 * diagnostic so a later re-verified reap can target the remaining resources.
 */
export const CleanupOutcome = Object.freeze({
  /** Every owned process instance, endpoint and temporary path was proven gone. */
  VERIFIED_CLEAN: 'VERIFIED_CLEAN',
  /** An owned resource provably remains: the process group, the endpoint or the profile. */
  RESIDUAL: 'RESIDUAL',
  /** The platform could not enumerate processes or re-prove an instance identity, so residue cannot be ruled out. */
  UNVERIFIABLE: 'UNVERIFIABLE',
  /** An unexpected error interrupted the cleanup itself, or a removal failed. */
  CLEANUP_ERROR: 'CLEANUP_ERROR',
})

// ---------------------------------------------------------------------------
// Process inspection and signalling

/** One inspection command run without throwing, keeping its exit status. */
function execProbe(command, args) {
  try {
    const output = execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return { ok: true, status: 0, output, error: null }
  } catch (error) {
    return {
      ok: false,
      status: typeof error.status === 'number' ? error.status : null,
      output: typeof error.stdout === 'string' ? error.stdout : '',
      error,
    }
  }
}

/** Parse one pid-per-line command output. */
function parsePidLines(output) {
  return output.trim().split('\n').filter(Boolean)
    .map(line => Number(line.trim()))
    .filter(pid => Number.isInteger(pid) && pid > 0)
}

/** Parse one `pid command line`-per-line command output. */
function parseCommandLines(output) {
  const matches = []
  for (const line of output.trim().split('\n')) {
    if (!line) continue
    const space = line.indexOf(' ')
    const pid = Number(space < 0 ? line : line.slice(0, space))
    if (!Number.isInteger(pid) || pid <= 0) continue
    matches.push({ pid, commandLine: space < 0 ? '' : line.slice(space + 1) })
  }
  return matches
}

/** Why one inspection channel is unavailable, rendered for a report. */
function probeFailureReason(label, probe) {
  const code = probe.error !== null && typeof probe.error.code === 'string' ? probe.error.code : null
  if (code === 'ENOENT') return label + ' is not installed'
  if (code === 'EACCES' || code === 'EPERM') return label + ' is not permitted in this sandbox'
  if (probe.status !== null) return label + ' exited with status ' + String(probe.status)
  return label + ' failed: ' + String(probe.error !== null && probe.error.message !== undefined ? probe.error.message : probe.error)
}

/**
 * The real OS process inspector.
 *
 * Every observation returns the identity the platform exposes. The creation
 * time comes from `ps -o lstart=`; the command line comes from
 * `ps -o command=`. Both can be unavailable in a nested sandbox, in which case
 * the record falls back to the Run ID/profile marker read through `pgrep -fl`,
 * which is the same token the ownership model already relies on.
 *
 * @returns a process inspector: isAlive, readIdentity, listGroup, listMatching
 *   and listeningPids. Every enumerating call distinguishes "unavailable" from
 *   "genuinely empty" so a caller can never mistake one for the other.
 */
export function createSystemProcessInspector() {
  return {
    /** Whether one pid exists; EPERM still means alive. */
    isAlive(pid) {
      return isPidAlive(pid)
    },
    /**
     * Read one process instance identity.
     * @param pid - process id.
     * @returns {{available: boolean, alive: boolean, startTime: string | null, commandLine: string | null, reason: string | null}}
     *   `available:false` means the platform could not be asked at all;
     *   `available:true, alive:false` means the process is provably gone.
     */
    readIdentity(pid) {
      if (!Number.isInteger(pid) || pid <= 0) {
        return { available: false, alive: false, startTime: null, commandLine: null, reason: 'invalid pid ' + String(pid) }
      }
      if (!isPidAlive(pid)) {
        return { available: true, alive: false, startTime: null, commandLine: null, reason: null }
      }
      const start = execProbe('ps', ['-o', 'lstart=', '-p', String(pid)])
      const command = execProbe('ps', ['-o', 'command=', '-p', String(pid)])
      const reasons = []
      if (!start.ok) reasons.push(probeFailureReason('ps creation time', start))
      if (!command.ok) reasons.push(probeFailureReason('ps command line', command))
      return {
        available: true,
        alive: true,
        startTime: start.ok ? start.output.trim() : null,
        commandLine: command.ok ? command.output.trim() : null,
        reason: reasons.length === 0 ? null : reasons.join('; '),
      }
    },
    /**
     * Enumerate one process group.
     * @param pgid - process group id.
     * @returns {{available: boolean, pids: number[], reason: string | null}} an
     *   unavailable enumeration is never reported as an empty group.
     */
    listGroup(pgid) {
      if (!Number.isInteger(pgid) || pgid <= 0) return { available: true, pids: [], reason: null }
      const probe = execProbe('pgrep', ['-g', String(pgid)])
      if (probe.ok) return { available: true, pids: parsePidLines(probe.output), reason: null }
      if (probe.status === 1) return { available: true, pids: [], reason: null }
      return { available: false, pids: [], reason: probeFailureReason('pgrep process group enumeration', probe) }
    },
    /**
     * Enumerate every process whose command line matches one literal token.
     * @param token - the unique Run ID/profile marker.
     * @returns {{available: boolean, matches: Array<{pid: number, commandLine: string}>, reason: string | null}}
     */
    listMatching(token) {
      if (typeof token !== 'string' || token.length === 0) return { available: false, matches: [], reason: 'empty run marker' }
      const probe = execProbe('pgrep', ['-fl', escapeForPgrep(token)])
      if (probe.ok) return { available: true, matches: parseCommandLines(probe.output), reason: null }
      if (probe.status === 1) return { available: true, matches: [], reason: null }
      return { available: false, matches: [], reason: probeFailureReason('pgrep command line matching', probe) }
    },
    /**
     * Enumerate the pids listening on one loopback TCP port.
     * @param port - TCP port.
     * @returns {{available: boolean, pids: number[], reason: string | null}}
     */
    listeningPids(port) {
      const probe = execProbe('lsof', ['-nP', '-a', '-iTCP:' + String(port), '-sTCP:LISTEN', '-Fp'])
      if (probe.ok) {
        const pids = []
        for (const line of probe.output.split('\n')) {
          const match = /^p(\d+)$/u.exec(line.trim())
          if (match !== null) pids.push(Number(match[1]))
        }
        return { available: true, pids, reason: null }
      }
      if (probe.status === 1) return { available: true, pids: [], reason: null }
      return { available: false, pids: [], reason: probeFailureReason('lsof listener enumeration', probe) }
    },
  }
}

/**
 * The real signal sink. The caller decides what to signal; this sink only sends
 * and reports the OS result. ESRCH is success: the process is already gone.
 *
 * @returns a signal sink: sendPid and sendGroup.
 */
export function createSystemSignalSink() {
  const send = (target, signal, negative) => {
    try {
      process.kill(negative ? -target : target, signal)
      return { ok: true, code: null, message: null }
    } catch (error) {
      const code = typeof error.code === 'string' ? error.code : 'UNKNOWN'
      return { ok: code === 'ESRCH', code, message: String(error.message ?? error) }
    }
  }
  return {
    /** Signal one process. */
    sendPid(pid, signal) {
      return send(pid, signal, false)
    },
    /** Signal one whole process group. */
    sendGroup(pgid, signal) {
      return send(pgid, signal, true)
    },
  }
}

/** Status strings used by the ownership verifier. */
const VERIFIED = 'verified'
const EXITED = 'exited'
const UNVERIFIED = 'unverified'
const UNVERIFIABLE = 'unverifiable'
const UNKNOWN = 'unknown'

/**
 * Re-verifiable process instance records for one owned process group.
 *
 * A record is `{ pid, startTime, token, origin }`:
 * - `origin: 'child'` is the ChildProcess this run spawned. While that handle
 *   is unreaped the kernel cannot reuse its pid, so the handle itself proves the
 *   instance; the observed creation time is still compared when both sides have
 *   one.
 * - every other record must re-prove itself through the creation time or the
 *   unique run marker in the command line. Records loaded from a durable lease
 *   are exactly this kind.
 *
 * `escalate()` re-verifies every record (and every live group member found by
 * enumeration) immediately before signalling. It never signals a pid whose
 * instance cannot be re-proven, never adopts an unverified group member, and
 * never falls back to a bare numeric pid from a historical record.
 *
 * Residual race: the kernel can recycle a pid between the final identity read
 * and the signal syscall. A recycled instance would have to carry the identical
 * unique run marker or an identical one-second creation timestamp, which the
 * OS does not guarantee impossible. That window is a few microseconds wide and
 * is not closed by any portable Node API; it is the documented residual risk.
 */
export class ProcessOwnership {
  #inspector
  #signalSink
  #records = new Map()
  #pgid
  #token
  #label
  #isMainChildExited
  #mainPid = null

  /**
   * @param options - inspector, signal sink, process group id, run marker,
   *   label, main pid and a direct-child exit probe.
   */
  constructor(options = {}) {
    this.#inspector = options.inspector ?? createSystemProcessInspector()
    this.#signalSink = options.signalSink ?? createSystemSignalSink()
    this.#pgid = Number.isInteger(options.pgid) ? options.pgid : null
    this.#token = typeof options.token === 'string' && options.token.length > 0 ? options.token : null
    this.#label = options.label ?? 'processes'
    this.#isMainChildExited = typeof options.isMainChildExited === 'function' ? options.isMainChildExited : null
    this.#mainPid = Number.isInteger(options.mainPid) ? options.mainPid : null
  }

  /** The process inspector this tracker uses. */
  get inspector() {
    return this.#inspector
  }

  /** The recorded main pid, or null. */
  get mainPid() {
    return this.#mainPid
  }

  /** Every recorded process instance, main first. */
  get records() {
    return [...this.#records.values()].sort((left, right) => (left.origin === 'child' ? -1 : right.origin === 'child' ? 1 : left.pid - right.pid))
  }

  /** Adopt a durable record (a lease entry) without trusting a bare pid. */
  adopt(record, origin = 'descendant') {
    if (record === null || record === undefined) return null
    const pid = record.pid
    if (!Number.isInteger(pid) || pid <= 0) return null
    const adopted = {
      pid,
      startTime: typeof record.startTime === 'string' ? record.startTime : null,
      token: typeof record.token === 'string' && record.token.length > 0 ? record.token : this.#token,
      origin,
    }
    this.#records.set(pid, adopted)
    return adopted
  }

  /** Adopt the durable main record. */
  adoptMain(record) {
    const adopted = this.adopt(record, 'descendant')
    if (adopted !== null) this.#mainPid = adopted.pid
    return adopted
  }

  /** Observe the spawned direct child and snapshot its identity. */
  observeChild(pid) {
    const identity = this.#inspector.readIdentity(pid)
    const record = {
      pid,
      startTime: identity.available === true && identity.alive === true ? identity.startTime : null,
      token: this.#token,
      origin: 'child',
    }
    this.#records.set(pid, record)
    this.#mainPid = pid
    return record
  }

  /** Snapshot the identity of one known descendant. */
  observeDescendant(pid) {
    const identity = this.#inspector.readIdentity(pid)
    const record = {
      pid,
      startTime: identity.available === true && identity.alive === true ? identity.startTime : null,
      token: this.#token,
      origin: 'descendant',
    }
    this.#records.set(pid, record)
    return record
  }

  /** Re-verify one recorded pid right now. */
  verify(pid) {
    const record = this.#records.get(pid)
    if (record === undefined) {
      return { status: UNKNOWN, record: null, reason: 'pid ' + String(pid) + ' has no ownership record' }
    }
    if (record.origin === 'child' && this.#isMainChildExited !== null && this.#isMainChildExited()) {
      return { status: EXITED, record, reason: null }
    }
    const identity = this.#inspector.readIdentity(pid)
    if (identity.available === false) {
      return { status: UNVERIFIABLE, record, reason: identity.reason ?? 'the process could not be inspected' }
    }
    if (identity.alive !== true) return { status: EXITED, record, reason: null }
    if (record.startTime !== null && identity.startTime !== null) {
      if (record.startTime !== identity.startTime) {
        return {
          status: UNVERIFIED,
          record,
          reason: 'pid ' + String(pid) + ' now names a different process instance (creation time changed)',
        }
      }
      // A one-second creation timestamp is not unique on its own; the run marker
      // must agree too when this record carries one.
      if (record.token === null) return { status: VERIFIED, record, reason: null }
      const matching = this.#inspector.listMatching(record.token)
      if (matching.available === false) {
        return { status: UNVERIFIABLE, record, reason: matching.reason ?? 'process enumeration is unavailable' }
      }
      if (!matching.matches.some(match => match.pid === pid)) {
        return {
          status: UNVERIFIED,
          record,
          reason: 'pid ' + String(pid) + ' does not carry the run marker ' + record.token,
        }
      }
      return { status: VERIFIED, record, reason: null }
    }
    // The creation time is unreadable in this environment. The direct child is
    // proven by its live ChildProcess handle; every other record must re-prove
    // itself through the unique run marker.
    if (record.origin === 'child') return { status: VERIFIED, record, reason: null }
    if (record.token === null) {
      return { status: UNVERIFIABLE, record, reason: 'no creation time or run marker proves pid ' + String(pid) }
    }
    const matching = this.#inspector.listMatching(record.token)
    if (matching.available === false) {
      return { status: UNVERIFIABLE, record, reason: matching.reason ?? 'process enumeration is unavailable' }
    }
    if (matching.matches.some(match => match.pid === pid)) return { status: VERIFIED, record, reason: null }
    return {
      status: UNVERIFIED,
      record,
      reason: 'pid ' + String(pid) + ' does not carry the run marker ' + record.token,
    }
  }

  /** Enumerate the owned process group, keeping "unavailable" distinct from empty. */
  listGroup() {
    if (this.#pgid === null) return { available: true, pids: [], reason: null }
    return this.#inspector.listGroup(this.#pgid)
  }

  /** Probe one group member that has no record yet; adopt it only when proven. */
  #probeMember(pid) {
    const identity = this.#inspector.readIdentity(pid)
    if (identity.available === false) {
      return { status: UNVERIFIABLE, reason: identity.reason ?? 'the process could not be inspected' }
    }
    if (identity.alive !== true) return { status: EXITED, reason: null }
    if (this.#token !== null) {
      const matching = this.#inspector.listMatching(this.#token)
      if (matching.available === false) {
        return { status: UNVERIFIABLE, reason: matching.reason ?? 'process enumeration is unavailable' }
      }
      if (matching.matches.some(match => match.pid === pid)) {
        this.observeDescendant(pid)
        return { status: VERIFIED, reason: null }
      }
    }
    return {
      status: UNKNOWN,
      reason: 'pid ' + String(pid) + ' is in the owned process group but does not prove the run marker',
    }
  }

  /**
   * Re-verify every recorded process and the current group, then signal the
   * proven subset. Never signals an unverified pid or an unknown group member.
   *
   * @param signal - SIGTERM or SIGKILL.
   * @returns the bounded escalation decision.
   */
  escalate(signal) {
    const decision = {
      signal,
      mode: 'none',
      groupSignalled: false,
      signalledPids: [],
      unknownPids: [],
      unverifiedPids: [],
      exitedPids: [],
      enumerationAvailable: true,
      enumerationReason: null,
      warnings: [],
      errors: [],
    }
    const group = this.listGroup()
    decision.enumerationAvailable = group.available
    decision.enumerationReason = group.reason ?? null
    if (group.available === false) {
      decision.warnings.push('[' + this.#label + '] process group ' + String(this.#pgid) + ' could not be enumerated (' + String(group.reason) + '); the remaining members cannot be proven')
    }
    const members = group.available ? group.pids : []
    const states = new Map()
    const consider = (pid) => {
      if (states.has(pid)) return states.get(pid)
      const result = this.#records.has(pid) ? this.verify(pid) : this.#probeMember(pid)
      states.set(pid, result)
      return result
    }
    for (const pid of members) consider(pid)
    for (const pid of [...this.#records.keys()]) consider(pid)
    const verifiedPids = []
    for (const [pid, result] of states) {
      if (result.status === VERIFIED) verifiedPids.push(pid)
      else if (result.status === EXITED) decision.exitedPids.push(pid)
      else if (result.status === UNKNOWN) decision.unknownPids.push(pid)
      else {
        decision.unverifiedPids.push(pid)
        if (result.reason !== null) decision.warnings.push('[' + this.#label + '] refusing to signal pid ' + String(pid) + ': ' + result.reason)
      }
    }
    const allMembersProven = group.available && members.length > 0 && members.every(pid => states.get(pid)?.status === VERIFIED)
    if (allMembersProven) {
      const result = this.#signalSink.sendGroup(this.#pgid, signal)
      if (result.ok) {
        decision.mode = 'process-group'
        decision.groupSignalled = true
        decision.signalledPids = [...members]
      } else {
        decision.errors.push('signal ' + signal + ' to process group ' + String(this.#pgid) + ' failed: ' + String(result.code))
      }
      return decision
    }
    const individually = group.available
      ? verifiedPids.filter(pid => members.includes(pid) || this.#records.has(pid))
      : verifiedPids
    for (const pid of individually) {
      const result = this.#signalSink.sendPid(pid, signal)
      if (result.ok) decision.signalledPids.push(pid)
      else decision.errors.push('signal ' + signal + ' to pid ' + String(pid) + ' failed: ' + String(result.code))
    }
    if (decision.signalledPids.length > 0) {
      decision.mode = group.available && members.length > 0 ? 'known-pids-partial-group' : 'known-pids'
    }
    if (decision.unknownPids.length > 0) {
      decision.warnings.push('[' + this.#label + '] process group ' + String(this.#pgid) + ' holds unowned member(s) ' + decision.unknownPids.join(',') + '; they are reported but never signalled')
    }
    return decision
  }

  /**
   * Classify the current residue without signalling anything.
   * @returns enumeration availability plus verified/unverified/exited members.
   */
  audit() {
    const group = this.listGroup()
    const audit = {
      enumerationAvailable: group.available,
      enumerationReason: group.reason ?? null,
      groupPids: group.available ? group.pids : [],
      verifiedPids: [],
      unknownPids: [],
      unverifiedPids: [],
      exitedPids: [],
      mainStatus: UNKNOWN,
      mainAlive: false,
    }
    const states = new Map()
    const consider = (pid) => {
      if (states.has(pid)) return states.get(pid)
      let result
      if (this.#records.has(pid)) result = this.verify(pid)
      else result = this.#probeMember(pid)
      states.set(pid, result)
      return result
    }
    for (const pid of audit.groupPids) consider(pid)
    for (const pid of [...this.#records.keys()]) consider(pid)
    for (const [pid, result] of states) {
      if (result.status === VERIFIED) audit.verifiedPids.push(pid)
      else if (result.status === EXITED) audit.exitedPids.push(pid)
      else if (result.status === UNKNOWN) audit.unknownPids.push(pid)
      else audit.unverifiedPids.push(pid)
    }
    if (this.#mainPid !== null) {
      const main = states.get(this.#mainPid)
      audit.mainStatus = main?.status ?? UNKNOWN
      audit.mainAlive = audit.mainStatus === VERIFIED || audit.mainStatus === UNVERIFIED || audit.mainStatus === UNVERIFIABLE
    }
    return audit
  }

  /** Snapshot only the process instances that prove their identity right now. */
  snapshotVerified() {
    const group = this.listGroup()
    if (group.available === false) return []
    const verified = []
    const states = new Map()
    for (const pid of group.pids) {
      const result = this.#records.has(pid) ? this.verify(pid) : this.#probeMember(pid)
      states.set(pid, result)
    }
    for (const pid of [...this.#records.keys()]) {
      if (!states.has(pid)) states.set(pid, this.verify(pid))
    }
    for (const [pid, result] of states) {
      if (result.status === VERIFIED) verified.push(this.#records.get(pid))
    }
    return verified
  }
}

/** The cleanup outcome implied by an inspection result set. */
function outcomeForEvidence(options) {
  if (options.unexpected === true) return CleanupOutcome.CLEANUP_ERROR
  if (options.enumerationAvailable === false) return CleanupOutcome.UNVERIFIABLE
  if (options.unverifiedPids.length > 0) return CleanupOutcome.UNVERIFIABLE
  if (options.mainExited !== true) return CleanupOutcome.RESIDUAL
  if (options.groupPids.length > 0) return CleanupOutcome.RESIDUAL
  if (options.endpointReleased !== true) return CleanupOutcome.RESIDUAL
  if (options.timedOut === true) return CleanupOutcome.RESIDUAL
  if (options.removalFailed === true) return CleanupOutcome.CLEANUP_ERROR
  return CleanupOutcome.VERIFIED_CLEAN
}

/** Escape one literal string for use inside a pgrep ERE pattern. */
export function escapeForPgrep(value) {
  let escaped = ''
  for (const character of String(value)) {
    if (REGEXP_SPECIALS.includes(character)) escaped += '\\'
    escaped += character
  }
  return escaped
}

/** Whether a pid currently exists (EPERM still means alive). */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/**
 * Enumerate one process group with an explicit availability result.
 *
 * @param pgid - process group id.
 * @returns {{available: boolean, pids: number[], reason: string | null}} an
 *   unavailable enumeration is never reported as an empty group.
 */
export function listProcessGroup(pgid) {
  return createSystemProcessInspector().listGroup(pgid)
}

/**
 * Legacy pid-only process group view.
 *
 * Lossy by construction: an enumeration failure and an empty group both return
 * [] so old callers keep working. New cleanup code must use listProcessGroup()
 * and the ProcessOwnership tracker, which distinguish the two.
 *
 * @param pgid - process group id.
 * @returns the pids of the group, or [] when empty or unavailable.
 */
export function pidsInGroup(pgid) {
  return listProcessGroup(pgid).pids
}

/**
 * Legacy command-line token match.
 *
 * Lossy by construction: an enumeration failure and no match both return [].
 * New code must use ProcessOwnership, which treats an unavailable enumeration
 * as UNVERIFIABLE.
 *
 * @param token - literal run marker.
 * @returns every matching pid with its command line.
 */
export function pidsMatchingToken(token) {
  return createSystemProcessInspector().listMatching(token).matches
}


/**
 * Reserve one free loopback TCP port.
 * @returns the port number.
 */
export async function freeTcpPort() {
  return await new Promise((resolvePort, rejectPort) => {
    const server = createServer()
    server.once('error', rejectPort)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resolvePort(port))
    })
  })
}

/**
 * Whether one loopback TCP port currently accepts connections.
 * @param port - TCP port.
 * @param timeoutMs - bounded connect timeout.
 * @returns true when something is listening.
 */
export async function isPortListening(port, timeoutMs = 300) {
  if (!Number.isInteger(port) || port <= 0) return false
  return await new Promise(resolveListening => {
    let settled = false
    const socket = connectTcp({ port, host: '127.0.0.1' })
    const finish = (listening) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolveListening(listening)
    }
    socket.setTimeout(Math.max(50, timeoutMs), () => finish(true))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

/**
 * Wait until one loopback TCP port refuses connections.
 * @param port - TCP port.
 * @param timeoutMs - bounded wait.
 * @returns whether the port was released.
 */
export async function waitForPortReleased(port, timeoutMs = 3000) {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  while (true) {
    if (!await isPortListening(port, 200)) return true
    if (Date.now() >= deadline) return false
    await sleep(50)
  }
}

/** Read and parse DevToolsActivePort; returns null when missing or malformed. */
export function readDevToolsActivePort(profileDir) {
  const file = join(profileDir, 'DevToolsActivePort')
  if (!existsSync(file)) return null
  try {
    const raw = readFileSync(file, 'utf8')
    const [portLine, wsLine] = raw.split('\n')
    const port = Number((portLine ?? '').trim())
    const browserWsPath = (wsLine ?? '').trim()
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null
    if (!browserWsPath.startsWith('/devtools/browser/')) return null
    return { port, browserWsPath, raw }
  } catch {
    return null
  }
}

/** Fetch JSON with a bounded timeout; returns null on any network failure. */
async function fetchJson(url, timeoutMs) {
  if (typeof fetch !== 'function') return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, timeoutMs)) })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

/** Extract the path component of one WebSocket URL, tolerating malformed input. */
function webSocketPath(url) {
  try {
    return new URL(String(url)).pathname
  } catch {
    return null
  }
}

/** Generate a unique, path-safe Run ID. */
export function newRunId(label = 'browser') {
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 32) || 'browser'
  return safeLabel + '-' + Date.now().toString(36) + '-' + String(process.pid) + '-' + randomBytes(4).toString('hex')
}

/** Default registry root. */
function defaultRegistryRoot() {
  return process.env[REGISTRY_ROOT_ENV] ?? join(tmpdir(), 'fusion-e2e-runs')
}

/** Default Chrome profile root. */
function defaultChromeRoot() {
  return process.env[CHROME_ROOT_ENV] ?? join(tmpdir(), 'fusion-e2e-chrome')
}

/** Build the Chrome argument list for one managed profile. */
function buildChromeArgs(profileDir) {
  return [
    // The legacy headless implementation is the stable one inside a nested
    // macOS sandbox; the new headless browser process aborts its page target.
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-crash-reporter',
    '--remote-allow-origins=*',
    '--disable-extensions',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    'about:blank',
  ]
}

/** Default launcher descriptor (the real installed Chrome). */
export function defaultChromeLauncher() {
  return { command: process.env.CHROME_PATH ?? DEFAULT_CHROME_PATH, args: [] }
}

/** Write one JSON file atomically. */
function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + '.' + String(process.pid) + '.tmp'
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n')
  renameSync(temporary, file)
}

/** Read one JSON file, returning null when missing or malformed. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * Verify that the DevTools endpoint belongs to the expected Chrome process.
 *
 * The ownership token is the browser WebSocket path Chrome wrote into this
 * profile's DevToolsActivePort: /json/version must serve exactly that path, the
 * listening socket must belong to a pid in the expected group when lsof is
 * available, and the spawned pid's command line must carry this profile
 * directory. A reachable /json/list alone never proves ownership.
 *
 * @param options - profile directory, port, expected WebSocket path and pids.
 * @returns the verification result with a bounded reason.
 */
export async function verifyDevToolsOwnership(options) {
  const warnings = []
  const deadline = Date.now() + (options.timeoutMs ?? 10000)
  let version = null
  while (Date.now() < deadline) {
    version = await fetchJson(options.endpoint + '/json/version', 1500)
    if (version !== null) break
    await sleep(100)
  }
  if (version === null) return { ok: false, reason: 'the endpoint did not answer /json/version', warnings }
  const servedPath = webSocketPath(version.webSocketDebuggerUrl)
  const servedPort = webSocketPort(version.webSocketDebuggerUrl)
  if (servedPath === null) return { ok: false, reason: 'the endpoint returned no usable webSocketDebuggerUrl', warnings, version }
  if (options.browserWsPath !== undefined && servedPath !== options.browserWsPath) {
    return {
      ok: false,
      reason: 'the endpoint serves WebSocket path ' + servedPath + ' but this profile wrote ' + options.browserWsPath,
      warnings,
      version,
    }
  }
  if (typeof options.port === 'number' && servedPort !== options.port) {
    return { ok: false, reason: 'the endpoint WebSocket URL does not carry the expected port ' + String(options.port), warnings, version }
  }
  const inspector = options.processInspector ?? createSystemProcessInspector()
  const listeners = inspector.listeningPids(options.port)
  if (listeners.available === false) {
    warnings.push('lsof is unavailable (' + String(listeners.reason) + '); endpoint ownership rests on the DevToolsActivePort token')
  } else if (listeners.pids.length === 0) {
    warnings.push('lsof reported no listener for the verified DevTools port (race tolerated)')
  } else {
    const expected = Array.isArray(options.expectedPids) && options.expectedPids.length > 0
      ? options.expectedPids
      : inspector.listGroup(options.expectedPgid).pids
    const foreign = listeners.pids.filter(pid => !expected.includes(pid))
    if (foreign.length > 0) {
      return {
        ok: false,
        reason: 'the listening socket on port ' + String(options.port) + ' belongs to pid(s) ' + foreign.join(',') + ' outside this run',
        warnings,
        version,
      }
    }
  }
  if (typeof options.profileDir === 'string' && options.profileDir.length > 0 && typeof options.expectedPid === 'number') {
    const matching = inspector.listMatching(options.profileDir)
    if (matching.available === false) {
      warnings.push('command line matching is unavailable (' + String(matching.reason) + '); the spawned pid identity rests on the launch record')
    } else if (!matching.matches.some(match => match.pid === options.expectedPid)) {
      return {
        ok: false,
        reason: 'the spawned pid ' + String(options.expectedPid) + ' does not carry --user-data-dir=' + options.profileDir,
        warnings,
        version,
      }
    }
  }
  return { ok: true, reason: null, warnings, version }
}

/** Port component of one WebSocket URL, or null. */
function webSocketPort(url) {
  try {
    const parsed = new URL(String(url))
    return parsed.port === '' ? null : Number(parsed.port)
  } catch {
    return null
  }
}

/** Wait until the DevTools HTTP endpoint of one browser exposes a page target. */
export async function waitForPageTarget(endpoint, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000
  const isAborted = options.isAborted ?? (() => false)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (isAborted()) throw new Error('the browser exited before a page target appeared at ' + endpoint)
    const list = await fetchJson(endpoint + '/json/list', 1500)
    if (Array.isArray(list)) {
      const page = list.find(target => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string')
      if (page !== undefined) return page
    }
    await sleep(150)
  }
  throw new Error('timed out waiting for the Chrome DevTools page target at ' + endpoint)
}

/**
 * One browser endpoint: ownership record, endpoint verification and CDP page
 * sessions. ManagedBrowser owns the OS process; AttachedBrowser is a driver's
 * view of a browser the parent runner owns.
 */
class BrowserEndpoint {
  #sessions = new Set()

  /** @param state - endpoint identity and ownership fields. */
  constructor(state) {
    this.label = state.label
    this.runId = state.runId
    this.port = state.port
    this.endpoint = state.endpoint
    this.profileDir = state.profileDir
    this.browserWsPath = state.browserWsPath
    this.pid = state.pid
    this.pgid = state.pgid ?? state.pid
    this.owned = state.owned === true
    this.leasePath = state.leasePath ?? null
    this.browserInfo = state.browserInfo ?? null
    this.ownerPidForVerification = state.ownerPidForVerification ?? null
    this.closed = false
  }

  /** Verify that the endpoint still serves this run's browser. */
  async verifyOwnership(options = {}) {
    return await verifyDevToolsOwnership({
      endpoint: this.endpoint,
      port: this.port,
      browserWsPath: this.browserWsPath,
      profileDir: this.profileDir,
      expectedPid: this.ownerPidForVerification ?? this.pid,
      expectedPgid: this.pgid,
      timeoutMs: options.timeoutMs ?? 10000,
    })
  }

  /**
   * Open one CDP page session on this endpoint.
   * @param options - page target and socket timeouts.
   * @returns the connected session.
   */
  async connectPage(options = {}) {
    if (this.closed) throw new Error('browser endpoint ' + this.label + ' is already disposed')
    const verification = await this.verifyOwnership({ timeoutMs: options.ownershipTimeoutMs ?? 10000 })
    if (!verification.ok) throw new BrowserLaunchError('refusing to use an unverified CDP endpoint for ' + this.label + ': ' + verification.reason, { verification })
    const target = await waitForPageTarget(this.endpoint, {
      timeoutMs: options.timeoutMs ?? 20000,
      isAborted: options.isAborted ?? (() => this.closed),
    })
    const session = await CdpSession.connect(target, { timeoutMs: options.connectTimeoutMs ?? 10000 })
    this.#sessions.add(session)
    return session
  }

  /** Close every CDP session this endpoint handed out. */
  releaseSessions(reason) {
    for (const session of this.#sessions) {
      try { session.close(reason) } catch { /* a session close never throws */ }
    }
    this.#sessions.clear()
  }

  /** Number of CDP sessions still tracked (diagnostics). */
  get sessionCount() {
    return this.#sessions.size
  }

  /** Fetch /json/version for the endpoint; null when it no longer answers. */
  async fetchVersion(timeoutMs = 1500) {
    return await fetchJson(this.endpoint + '/json/version', timeoutMs)
  }
}

/** A browser owned by this process. */
export class ManagedBrowser extends BrowserEndpoint {
  #stdout = new BoundedTail()
  #stderr = new BoundedTail()
  #exitInfo = null
  #spawnError = null
  #exitPromise
  #resolveExit = null
  #disposePromise = null
  #disposing = false
  #ownership
  #inspector
  #signalSink
  #report = null
  #warningsAtLaunch = []
  #ownerStartedAt

  /** @param state - launch state produced by launchManagedBrowser. */
  constructor(state) {
    super(state)
    this.owned = true
    this.leasePath = state.leasePath ?? null
    this.chromeLauncher = state.chromeLauncher
    this.cleanupTimeoutMs = state.cleanupTimeoutMs
    this.gracefulTimeoutMs = state.gracefulTimeoutMs
    this.termTimeoutMs = state.termTimeoutMs
    this.killTimeoutMs = state.killTimeoutMs
    this.verifyTimeoutMs = state.verifyTimeoutMs
    this.rootRunId = state.rootRunId
    this.rootRunDir = state.rootRunDir
    this.ownerPid = state.ownerPid
    this.child = state.child
    this.pid = state.child.pid
    this.pgid = this.pid
    this.spawned = this.pid !== undefined
    this.leaseWritten = false
    this.ownsRunDir = state.ownsRunDir === true
    this.#ownerStartedAt = state.ownerStartedAt ?? new Date().toISOString()
    this.#inspector = state.processInspector ?? createSystemProcessInspector()
    this.#signalSink = state.signalSink ?? createSystemSignalSink()
    this.#ownership = new ProcessOwnership({
      inspector: this.#inspector,
      signalSink: this.#signalSink,
      pgid: this.pgid,
      token: this.profileDir,
      label: this.label,
      isMainChildExited: () => this.hasExited(),
    })
    this.#exitPromise = new Promise(resolve => { this.#resolveExit = resolve })
    const child = state.child
    child.stdout?.on('data', chunk => this.#stdout.push(chunk))
    child.stderr?.on('data', chunk => this.#stderr.push(chunk))
    child.once('exit', (code, signal) => {
      this.#exitInfo = { code, signal }
      this.#resolveExit()
    })
    child.once('error', (error) => {
      this.#spawnError = error
      this.#resolveExit()
    })
    if (this.pid !== undefined) this.#ownership.observeChild(this.pid)
  }

  /** Release the Chrome process, its process group, CDP endpoint and profile. */
  async dispose(options = {}) {
    if (this.#disposePromise !== null) return await this.#disposePromise
    this.#disposePromise = this.#disposeInternal(options)
    return await this.#disposePromise
  }

  /** Final cleanup report, or null before disposal. */
  get report() { return this.#report }

  /** Whether disposal has started. */
  get disposing() { return this.#disposing }

  /** The process inspector this browser uses. */
  get processInspector() { return this.#inspector }

  /** Every re-verifiable process record this browser currently holds. */
  get processRecords() { return this.#ownership.records }

  /** Bounded captured stdout tail. */
  stdoutTail(limit = 2048) { return this.#stdout.tail(limit) }

  /** Bounded captured stderr tail. */
  stderrTail(limit = 2048) { return this.#stderr.tail(limit) }

  /** Env vars a driver child needs to attach to this browser. */
  envForChild(extra = {}) {
    return {
      ...extra,
      [ENDPOINT_ENV]: this.endpoint,
      [LEASE_ENV]: this.leasePath,
      [BROWSER_RUN_ID_ENV]: this.runId,
    }
  }

  /**
   * The durable ownership record for the current state.
   *
   * A lease is the minimal proof a later reaper needs: the Run ID, the profile
   * directory (the run marker), the recorded process instances with the identity
   * observed when they were taken, and the process group. A bare pid is never
   * the only ownership fact.
   */
  #leaseFields() {
    const records = this.#ownership.records
    const main = records.find(record => record.origin === 'child') ?? null
    return {
      schemaVersion: LEASE_SCHEMA_VERSION,
      runId: this.runId,
      label: this.label,
      rootRunId: this.rootRunId,
      rootRunDir: this.rootRunDir,
      ownerPid: this.ownerPid,
      ownerStartedAt: this.#ownerStartedAt,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port > 0 ? this.port : null,
      endpoint: this.endpoint === '' ? null : this.endpoint,
      profileDir: this.profileDir,
      browserWsPath: this.browserWsPath === '' ? null : this.browserWsPath,
      chromeCommand: this.chromeLauncher?.command ?? null,
      mainProcess: main,
      processes: records,
      knownPids: records.map(record => record.pid),
    }
  }

  /**
   * Persist one lease state atomically.
   *
   * @param state - launching, spawned or ready.
   * @param extra - additional lease fields (port, endpoint, browser path).
   * @returns whether the lease was written.
   * @throws when the lease cannot be written: a launch without durable
   *   ownership is not a launch this runner can recover.
   */
  persistLeaseState(state, extra = {}) {
    if (this.leasePath === null) return false
    const record = { ...this.#leaseFields(), ...extra, state, updatedAt: new Date().toISOString() }
    writeJsonAtomic(this.leasePath, record)
    this.leaseWritten = true
    return true
  }

  /** Snapshot the process instances that prove their identity right now. */
  snapshotOwnedProcesses() {
    return this.#ownership.snapshotVerified()
  }

  /** Begin the launch flow: record the durable intent, spawn Chrome, prove the endpoint. */
  static async launch(options = {}) {
    const label = options.label ?? 'browser'
    const runId = options.runId ?? newRunId(label)
    const chromeLauncher = options.chromeLauncher ?? defaultChromeLauncher()
    const rootRunId = options.rootRunId ?? runId
    const rootRunDir = options.rootRunDir ?? defaultStandaloneRunDir(runId, options.registryRoot)
    const ownerPid = options.ownerPid ?? process.pid
    const cleanupTimeoutMs = options.cleanupTimeoutMs ?? 30000
    const startupTimeoutMs = options.startupTimeoutMs ?? 30000
    const profileDir = options.profileDir ?? join(options.chromeRoot ?? defaultChromeRoot(), runId)
    const registryRoot = options.registryRoot ?? defaultRegistryRoot()
    const processInspector = options.processInspector ?? createSystemProcessInspector()
    const signalSink = options.signalSink ?? createSystemSignalSink()
    mkdirSync(rootRunDir, { recursive: true })
    writeJsonAtomic(join(rootRunDir, 'run.json'), {
      schemaVersion: 1,
      runId: rootRunId,
      ownerPid,
      label,
      startedAt: new Date().toISOString(),
    })

    assertProfileReusable(profileDir, { registryRoot })
    mkdirSync(profileDir, { recursive: true })
    writeJsonAtomic(join(profileDir, OWNER_MARKER), {
      schemaVersion: 1,
      runId,
      rootRunId,
      ownerPid,
      label,
      createdAt: new Date().toISOString(),
    })

    const leasePath = join(rootRunDir, sanitizeFileLabel(label) + '-' + runId + LEASE_SUFFIX)
    const ownerStartedAt = new Date().toISOString()
    // Durable launch intent BEFORE the spawn: a Runner SIGKILL between the spawn
    // and the identity registration leaves this intent behind and a reaper then
    // reports UNVERIFIABLE instead of guessing. The unrecoverable window is the
    // syscall gap between spawn() returning in memory and the 'spawned' update
    // below; nothing durable can name that pid during the gap.
    writeJsonAtomic(leasePath, {
      schemaVersion: LEASE_SCHEMA_VERSION,
      state: 'launching',
      runId,
      label,
      rootRunId,
      rootRunDir,
      ownerPid,
      ownerStartedAt,
      pid: null,
      pgid: null,
      port: null,
      endpoint: null,
      profileDir,
      browserWsPath: null,
      chromeCommand: chromeLauncher.command ?? null,
      mainProcess: null,
      processes: [],
      knownPids: [],
      createdAt: ownerStartedAt,
      updatedAt: ownerStartedAt,
    })

    const args = [...buildChromeArgs(profileDir), ...(options.extraChromeArgs ?? [])]
    let child
    try {
      child = spawn(chromeLauncher.command, [...(chromeLauncher.args ?? []), ...args], {
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...(options.env ?? {}) },
      })
    } catch (error) {
      removeLaunchMaterial(leasePath, profileDir)
      if (options.rootRunDir === undefined) {
        try { rmSync(rootRunDir, { recursive: true, force: true }) } catch { /* the launch error is the report */ }
      }
      throw new BrowserLaunchError('Chrome could not be spawned: ' + String(error && error.message ? error.message : error), { cause: error, label })
    }

    const browser = new ManagedBrowser({
      label,
      runId,
      rootRunId,
      rootRunDir,
      ownerPid,
      ownerStartedAt,
      chromeLauncher,
      cleanupTimeoutMs,
      gracefulTimeoutMs: options.gracefulTimeoutMs ?? 5000,
      termTimeoutMs: options.termTimeoutMs ?? 3000,
      killTimeoutMs: options.killTimeoutMs ?? 3000,
      verifyTimeoutMs: options.verifyTimeoutMs ?? 5000,
      profileDir,
      leasePath,
      child,
      ownsRunDir: options.rootRunDir === undefined,
      port: 0,
      endpoint: '',
      browserWsPath: '',
      pid: child.pid,
      processInspector,
      signalSink,
    })

    try {
      // Register the real process instance as soon as the ChildProcess exists;
      // the intent above only names the profile, this update names the process.
      browser.persistLeaseState('spawned')
      const discovered = await discoverDevToolsPort(browser, startupTimeoutMs)
      browser.port = discovered.port
      browser.endpoint = 'http://127.0.0.1:' + String(discovered.port)
      browser.browserWsPath = discovered.browserWsPath
      const verification = await verifyDevToolsOwnership({
        endpoint: browser.endpoint,
        port: browser.port,
        browserWsPath: browser.browserWsPath,
        profileDir,
        expectedPid: browser.pid,
        expectedPgid: browser.pgid,
        timeoutMs: Math.min(10000, Math.max(1000, startupTimeoutMs)),
        processInspector,
      })
      if (!verification.ok) {
        // A Chrome that exits while the endpoint is being verified stops carrying
        // its command line (an unreaped zombie has none), so the ownership check
        // can only see a vanished pid. Give the exit a bounded moment to surface
        // before classifying the failure as an ownership problem.
        if (browser.hasExited() || await browser.waitForExit(500)) {
          const exitInfo = browser.exitInfo
          throw new BrowserLaunchError('Chrome exited before the managed endpoint could be verified (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', { verification })
        }
        throw new BrowserLaunchError('the managed Chrome endpoint failed ownership verification: ' + verification.reason, { verification })
      }
      for (const warning of verification.warnings) browser.#warningsAtLaunch.push(warning)
      browser.browserInfo = verification.version
      browser.persistLeaseState('ready', {
        port: browser.port,
        endpoint: browser.endpoint,
        browserWsPath: browser.browserWsPath,
        processes: browser.snapshotOwnedProcesses(),
      })
      // The endpoint can disappear between the ownership verification and the
      // lease write. A launch only succeeds for a browser whose endpoint is still
      // answering; otherwise the exit must surface here, with cleanup attached,
      // instead of later as an unexplained CDP failure.
      if (browser.hasExited() || await browser.fetchVersion(1000) === null) {
        const exitInfo = browser.exitInfo
        throw new BrowserLaunchError('Chrome exited before the managed endpoint was ready (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', { verification })
      }
      browser.leaseWritten = true
      return browser
    } catch (error) {
      const report = await browser.dispose({ launchFailed: true })
      if (report.outcome === CleanupOutcome.VERIFIED_CLEAN && browser.pid === undefined && options.rootRunDir === undefined) {
        try { rmSync(rootRunDir, { recursive: true, force: true }) } catch { /* the launch error is the report */ }
      }
      if (error instanceof BrowserLaunchError) {
        error.details.report = report
        error.details.outcome = report.outcome
        error.details.diagnostics = { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() }
        throw error
      }
      throw new BrowserLaunchError('the managed Chrome for ' + label + ' failed to start: ' + String(error && error.message ? error.message : error), {
        cause: error,
        report,
        outcome: report.outcome,
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
  }

  /** Whether the main Chrome process has exited. */
  hasExited() {
    return this.#exitInfo !== null || this.#spawnError !== null || this.pid === undefined
  }

  /** Wait for the main process to exit, up to a timeout. */
  async waitForExit(timeoutMs) {
    if (this.hasExited()) return true
    await Promise.race([this.#exitPromise, sleep(Math.max(0, timeoutMs))])
    return this.hasExited()
  }

  /** The final exit status of the main process, if known. */
  get exitInfo() { return this.#exitInfo }

  /** The spawn error, if the process never started. */
  get spawnError() { return this.#spawnError }

  /** Try the browser-level CDP Browser.close; returns whether the command was sent. */
  async #requestBrowserClose(timeoutMs) {
    const version = await this.fetchVersion(Math.min(1500, Math.max(200, timeoutMs)))
    if (version === null) return { sent: false, reason: 'the endpoint does not answer /json/version' }
    const servedPath = webSocketPath(version.webSocketDebuggerUrl)
    if (servedPath !== this.browserWsPath) return { sent: false, reason: 'the endpoint serves a different browser WebSocket path' }
    let session
    try {
      session = await CdpSession.connect({ webSocketDebuggerUrl: version.webSocketDebuggerUrl }, { timeoutMs: Math.max(500, Math.min(3000, timeoutMs)) })
    } catch (error) {
      return { sent: false, reason: 'the browser-level CDP socket could not connect: ' + String(error && error.message ? error.message : error) }
    }
    const sent = session.send('Browser.close', {}, { timeoutMs: 2000 }).then(() => 'acknowledged', () => 'socket-closed')
    await Promise.race([sent, sleep(Math.max(150, Math.min(1000, timeoutMs)))])
    session.close('Browser.close was sent')
    return { sent: true, reason: null }
  }

  /**
   * Re-verify the owned process instances and signal the proven subset.
   *
   * The ownership tracker re-reads every identity immediately before the signal;
   * a record whose instance changed, an unknown group member or an unavailable
   * enumeration is reported and never signalled.
   *
   * @returns the escalation decision.
   */
  #signalOwnedProcesses(signal, report) {
    if (this.pid === undefined) {
      return { signal, mode: 'none', groupSignalled: false, signalledPids: [], unknownPids: [], unverifiedPids: [], exitedPids: [], enumerationAvailable: true, warnings: [], errors: [] }
    }
    const decision = this.#ownership.escalate(signal)
    report.enumerationAvailable = decision.enumerationAvailable
    for (const warning of decision.warnings) if (!report.warnings.includes(warning)) report.warnings.push(warning)
    for (const error of decision.errors) report.errors.push(error)
    for (const pid of decision.unverifiedPids) if (!report.unverifiedPids.includes(pid)) report.unverifiedPids.push(pid)
    for (const pid of decision.unknownPids) if (!report.unknownPids.includes(pid)) report.unknownPids.push(pid)
    if (decision.groupSignalled) {
      report.attempts.push({ signal, mode: 'process-group', pgid: this.pgid })
    } else {
      report.attempts.push({
        signal,
        mode: decision.mode,
        pids: decision.signalledPids,
        unknownPids: decision.unknownPids,
        unverifiedPids: decision.unverifiedPids,
        enumerationAvailable: decision.enumerationAvailable,
      })
    }
    return decision
  }

  /** Verify the owned endpoint no longer serves this browser's WebSocket path. */
  async #verifyEndpointReleased(budgetMs, report) {
    const deadline = Date.now() + Math.max(0, budgetMs)
    while (true) {
      const version = await this.fetchVersion(1200)
      if (version === null) {
        const listeners = this.#inspector.listeningPids(this.port)
        if (listeners.available === false) {
          report.warnings.push('the listener of the owned DevTools port ' + String(this.port) + ' could not be enumerated (' + String(listeners.reason) + '); the endpoint is gone by its WebSocket token')
          return true
        }
        if (listeners.pids.length > 0) {
          const owned = listeners.pids.filter(pid => this.#ownership.verify(pid).status === VERIFIED || (pid === this.pid && !this.hasExited()))
          if (owned.length > 0) {
            if (Date.now() >= deadline) {
              report.errors.push('cleanup verification timed out: pid(s) ' + owned.join(',') + ' still listen on the owned DevTools port ' + String(this.port))
              return false
            }
            await sleep(100)
            continue
          }
          report.warnings.push('DevTools port ' + String(this.port) + ' is now listened on by foreign pid(s) ' + listeners.pids.join(',') + ' (the owned endpoint is gone)')
        }
        return true
      }
      const servedPath = webSocketPath(version.webSocketDebuggerUrl)
      if (servedPath !== null && servedPath !== this.browserWsPath) {
        report.warnings.push('DevTools port ' + String(this.port) + ' now serves a different browser; the owned endpoint is gone')
        return true
      }
      if (Date.now() >= deadline) {
        report.errors.push('cleanup verification timed out: the owned CDP endpoint still serves ' + String(servedPath) + ' on port ' + String(this.port))
        return false
      }
      await sleep(150)
    }
  }

  /** Keep the minimal ownership proof and the diagnostic for a later re-verified reap. */
  #preserveOwnershipEvidence(report, outcome) {
    const state = outcome === CleanupOutcome.UNVERIFIABLE
      ? 'unverifiable'
      : outcome === CleanupOutcome.CLEANUP_ERROR
        ? 'cleanup-error'
        : 'residual'
    try {
      if (this.leasePath !== null) {
        const existing = readJson(this.leasePath)
        const base = existing !== null && typeof existing === 'object' ? existing : {}
        writeJsonAtomic(this.leasePath, {
          ...base,
          ...this.#leaseFields(),
          state,
          processes: this.#ownership.records,
          cleanup: {
            outcome,
            at: new Date().toISOString(),
            enumerationAvailable: report.enumerationAvailable,
            residualPids: report.residualPids,
            unverifiedPids: report.unverifiedPids,
            attempts: report.attempts,
            warnings: report.warnings,
            errors: report.errors,
            diagnostics: {
              stdoutTail: this.#stdout.tail(4000),
              stderrTail: this.#stderr.tail(4000),
            },
          },
          updatedAt: new Date().toISOString(),
        })
      }
      report.preserved = {
        leasePath: this.leasePath,
        profileDir: this.profileDir,
        runDir: this.ownsRunDir ? this.rootRunDir : null,
      }
      report.remaining = {
        pids: report.residualPids,
        unverifiedPids: report.unverifiedPids,
        endpointOwned: report.endpointReleased === false,
        profileDir: existsSync(this.profileDir),
        leasePath: this.leasePath !== null && existsSync(this.leasePath),
      }
      report.pending = {
        state,
        leasePath: this.leasePath,
        reap: 'node scripts/e2e/reap-browsers.mjs --root <registryRoot> --max-age-ms 0',
      }
    } catch (error) {
      report.errors.push('the ownership evidence could not be preserved: ' + String(error && error.message ? error.message : error))
    }
  }

  /** The actual bounded disposal pipeline. */
  async #disposeInternal(options) {
    this.#disposing = true
    const startedAt = Date.now()
    const deadline = startedAt + (options.cleanupTimeoutMs ?? this.cleanupTimeoutMs)
    const report = {
      label: this.label,
      runId: this.runId,
      rootRunId: this.rootRunId,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port || null,
      endpoint: this.endpoint || null,
      profileDir: this.profileDir,
      leasePath: this.leasePath,
      spawned: this.spawned,
      owned: true,
      outcome: null,
      strategy: null,
      attempts: [],
      warnings: [...this.#warningsAtLaunch],
      errors: [],
      mainExited: false,
      exitCode: null,
      exitSignal: null,
      enumerationAvailable: true,
      processGroupEmpty: false,
      residualPids: [],
      unverifiedPids: [],
      unknownPids: [],
      endpointReleased: false,
      profileRemoved: false,
      leaseRemoved: false,
      timedOut: false,
      preserved: null,
      remaining: null,
      pending: null,
      durationMs: 0,
      diagnostics: null,
      ok: false,
    }
    const remaining = () => Math.max(0, deadline - Date.now())
    let unexpected = null
    try {
      this.releaseSessions('the owned browser is being disposed')
      if (this.spawnError !== null) {
        report.strategy = 'launch-failed'
        report.processGroupEmpty = true
      } else if (this.pid !== undefined) {
        if (this.hasExited()) {
          report.strategy = 'already-exited'
        } else {
          const close = await this.#requestBrowserClose(Math.min(2500, Math.max(500, remaining())))
          if (close.sent) {
            report.attempts.push({ step: 'browser-close' })
            const closed = await this.waitForExit(Math.min(this.gracefulTimeoutMs, remaining()))
            if (closed) report.strategy = 'browser-close'
          } else {
            report.attempts.push({ step: 'browser-close-unavailable', reason: close.reason })
          }
        }
        if (!this.hasExited() && remaining() > 0) {
          this.#signalOwnedProcesses('SIGTERM', report)
          await this.waitForExit(Math.min(this.termTimeoutMs, remaining()))
          if (this.hasExited()) report.strategy = 'sigterm'
        }
        if (!this.hasExited()) {
          this.#signalOwnedProcesses('SIGKILL', report)
          await this.waitForExit(Math.min(this.killTimeoutMs, remaining()))
          report.strategy = 'sigkill'
        }
        if (!this.hasExited() && remaining() <= 0) {
          report.timedOut = true
          report.errors.push('cleanup exceeded its ' + String(options.cleanupTimeoutMs ?? this.cleanupTimeoutMs) + 'ms budget before the main process exited')
        }
        // Residual escalation. An enumerated member is never added to the owned
        // set before its identity is verified: unknown members are reported and
        // left alone, and an unavailable enumeration stops the loop as
        // UNVERIFIABLE instead of spinning.
        for (let round = 0; round < 4 && remaining() > 0; round += 1) {
          const group = this.#ownership.listGroup()
          report.enumerationAvailable = group.available
          if (group.available === false) {
            report.errors.push('cleanup verification failed: process group ' + String(this.pgid) + ' could not be enumerated (' + String(group.reason) + '); residue cannot be confirmed')
            break
          }
          if (group.pids.length === 0) break
          const decision = this.#signalOwnedProcesses('SIGKILL', report)
          await this.waitForExit(Math.min(500, remaining()))
          if (decision.signalledPids.length === 0) {
            report.errors.push('cleanup verification failed: process group ' + String(this.pgid) + ' holds member(s) ' + group.pids.join(',') + ' whose ownership cannot be re-proven')
            break
          }
        }
        const audit = this.#ownership.audit()
        report.enumerationAvailable = audit.enumerationAvailable
        report.residualPids = audit.groupPids
        report.unverifiedPids = audit.unverifiedPids
        for (const pid of audit.unknownPids) if (!report.unknownPids.includes(pid)) report.unknownPids.push(pid)
        report.processGroupEmpty = audit.enumerationAvailable && audit.groupPids.length === 0
        if (audit.enumerationAvailable === false) {
          report.errors.push('cleanup verification failed: the owned process group could not be enumerated; zero residue cannot be proven')
        } else if (audit.groupPids.length > 0) {
          report.errors.push('cleanup verification failed: process group ' + String(this.pgid) + ' still holds pid(s) ' + audit.groupPids.join(','))
        }
        if (audit.unverifiedPids.length > 0) {
          report.errors.push('cleanup verification failed: ownership of pid(s) ' + audit.unverifiedPids.join(',') + ' cannot be re-proven')
        }
        if (!this.hasExited()) {
          report.errors.push('cleanup verification failed: the Chrome main process ' + String(this.pid) + ' is still alive')
        }
      } else {
        report.strategy = 'launch-failed'
        report.processGroupEmpty = true
      }
      report.mainExited = this.hasExited()
      const exitInfo = this.#exitInfo
      if (exitInfo !== null) {
        report.exitCode = exitInfo.code
        report.exitSignal = exitInfo.signal
      }
      if (this.endpoint !== '') {
        report.endpointReleased = await this.#verifyEndpointReleased(Math.min(this.verifyTimeoutMs, remaining()), report)
      } else {
        report.endpointReleased = true
      }
    } catch (error) {
      unexpected = error
      report.errors.push('cleanup failed unexpectedly: ' + String(error && error.stack ? error.stack : error))
    }

    let outcome = outcomeForEvidence({
      unexpected: unexpected !== null,
      enumerationAvailable: report.enumerationAvailable,
      unverifiedPids: report.unverifiedPids,
      mainExited: report.mainExited,
      groupPids: report.residualPids,
      endpointReleased: report.endpointReleased,
      timedOut: report.timedOut,
      removalFailed: false,
    })
    if (outcome === CleanupOutcome.VERIFIED_CLEAN) {
      // Only positive evidence may delete ownership material. The lease is
      // removed last so an interrupted removal keeps the proof a reaper needs.
      if (this.leasePath !== null) {
        try {
          if (existsSync(this.profileDir)) rmSync(this.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
        } catch (error) {
          report.errors.push('the Chrome profile directory could not be removed: ' + String(error && error.message ? error.message : error))
        }
        report.profileRemoved = !existsSync(this.profileDir)
        if (!report.profileRemoved) report.errors.push('cleanup verification failed: the Chrome profile directory ' + this.profileDir + ' still exists')
        if (report.profileRemoved) {
          try {
            rmSync(this.leasePath, { force: true })
          } catch (error) {
            report.errors.push('the ownership lease could not be removed: ' + String(error && error.message ? error.message : error))
          }
        }
        report.leaseRemoved = !existsSync(this.leasePath)
        if (!report.leaseRemoved) report.errors.push('cleanup verification failed: the ownership lease ' + this.leasePath + ' still exists')
        if (report.profileRemoved && report.leaseRemoved && this.ownsRunDir) {
          try {
            const leftovers = existsSync(this.rootRunDir) ? readdirSync(this.rootRunDir) : []
            if (!leftovers.some(entry => entry.endsWith(LEASE_SUFFIX))) rmSync(this.rootRunDir, { recursive: true, force: true })
          } catch {
            // The run directory is best-effort registry metadata, not a resource guarantee.
          }
        }
        if (!report.profileRemoved || !report.leaseRemoved) outcome = CleanupOutcome.CLEANUP_ERROR
      } else {
        try {
          if (existsSync(this.profileDir)) rmSync(this.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
        } catch (error) {
          report.errors.push('the Chrome profile directory could not be removed: ' + String(error && error.message ? error.message : error))
        }
        report.profileRemoved = !existsSync(this.profileDir)
        report.leaseRemoved = true
        if (!report.profileRemoved) outcome = CleanupOutcome.CLEANUP_ERROR
      }
    } else {
      report.profileRemoved = !existsSync(this.profileDir)
      report.leaseRemoved = this.leasePath === null || !existsSync(this.leasePath)
      this.#preserveOwnershipEvidence(report, outcome)
    }
    report.outcome = outcome
    report.ok = outcome === CleanupOutcome.VERIFIED_CLEAN
    report.durationMs = Date.now() - startedAt
    report.diagnostics = {
      stdoutTail: this.#stdout.tail(1500),
      stderrTail: this.#stderr.tail(1500),
    }
    report.summary = summarizeCleanupReport(report)
    this.closed = true
    this.#report = report
    if (options.throwOnFailure === true && !report.ok) {
      throw new BrowserCleanupError('managed browser cleanup failed for ' + this.label + ': ' + report.summary, report)
    }
    return report
  }
}

/** Remove launch material when Chrome never started (no process owns it yet). */
function removeLaunchMaterial(leasePath, profileDir) {
  try { rmSync(leasePath, { force: true }) } catch { /* the profile removal below is the guarantee */ }
  try { rmSync(profileDir, { recursive: true, force: true }) } catch { /* best effort before the launch error surfaces */ }
}

/** A driver's view of a parent-owned browser. */
export class AttachedBrowser extends BrowserEndpoint {
  #attachedReport = null

  /** @param state - lease-derived endpoint identity. */
  constructor(state) {
    super(state)
    this.owned = false
    this.lease = state.lease ?? null
  }

  /** Release only this driver's CDP sessions; the parent runner owns the Chrome. */
  async dispose() {
    if (this.#attachedReport !== null) return this.#attachedReport
    this.releaseSessions('the driver is releasing its CDP sessions')
    this.closed = true
    this.#attachedReport = {
      label: this.label,
      runId: this.runId,
      rootRunId: this.lease?.rootRunId ?? null,
      pid: this.pid ?? null,
      pgid: this.pgid ?? null,
      port: this.port ?? null,
      endpoint: this.endpoint,
      profileDir: this.profileDir,
      leasePath: this.leasePath,
      spawned: false,
      owned: false,
      outcome: CleanupOutcome.VERIFIED_CLEAN,
      strategy: 'attached',
      attempts: [],
      warnings: [],
      errors: [],
      mainExited: false,
      exitCode: null,
      exitSignal: null,
      processGroupEmpty: true,
      residualPids: [],
      endpointReleased: true,
      profileRemoved: false,
      leaseRemoved: true,
      timedOut: false,
      durationMs: 0,
      diagnostics: null,
      ok: true,
      summary: 'attached browser: the driver released its CDP sessions and the parent runner owns the browser',
    }
    return this.#attachedReport
  }
}

/**
 * Find the first durable lease that names one profile directory.
 *
 * @param profileDir - explicit profile directory.
 * @param registryRoot - run registry root.
 * @returns the parsed lease with its path, or null.
 */
function findLeaseForProfile(profileDir, registryRoot) {
  if (!existsSync(registryRoot)) return null
  let entries
  try {
    entries = readdirSync(registryRoot)
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    const runDir = join(registryRoot, entry)
    let files
    try {
      files = readdirSync(runDir)
    } catch {
      continue
    }
    for (const fileName of files) {
      if (!fileName.endsWith(LEASE_SUFFIX)) continue
      const leasePath = join(runDir, fileName)
      const lease = readJson(leasePath)
      if (lease === null || lease.profileDir !== profileDir) continue
      return { ...lease, __leasePath: leasePath }
    }
  }
  return null
}

/**
 * Validate that an explicit profile directory can be reused by a new run.
 *
 * A preserved lease means the profile is ownership evidence for a run that was
 * not proven clean; the new run must not reuse the profile or its DevTools
 * endpoint before that lease is reaped. A live owner or a live process carrying
 * the profile marker is refused outright; a dead unmarked profile is removed.
 *
 * @param profileDir - explicit profile directory.
 * @param options - registry root used to look for preserved leases.
 */
function assertProfileReusable(profileDir, options = {}) {
  const registryRoot = options.registryRoot ?? defaultRegistryRoot()
  const lease = findLeaseForProfile(profileDir, registryRoot)
  if (lease !== null) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' is preserved as ownership evidence for run ' + String(lease.runId) + ' (state=' + String(lease.state) + '); refusing to reuse it before it is reaped')
  }
  if (!existsSync(profileDir)) return
  const owner = readJson(join(profileDir, OWNER_MARKER))
  if (owner !== null && !isPidAlive(owner.ownerPid)) {
    rmSync(profileDir, { recursive: true, force: true })
    return
  }
  const active = pidsMatchingToken(profileDir)
  if (active.length > 0) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' is still used by pid(s) ' + active.map(match => match.pid).join(',') + '; refusing to reuse it')
  }
  if (owner !== null && isPidAlive(owner.ownerPid)) {
    throw new BrowserLaunchError('the Chrome profile ' + profileDir + ' belongs to a live run and cannot be reused')
  }
  rmSync(profileDir, { recursive: true, force: true })
}

/** Create the default run directory for a standalone (driver self-launched) browser. */
function defaultStandaloneRunDir(runId, registryRoot) {
  return join(registryRoot ?? defaultRegistryRoot(), 'standalone-' + runId)
}

/** Sanitize one label for use in a file name. */
function sanitizeFileLabel(label) {
  return String(label).replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 48) || 'browser'
}

/** Wait for DevToolsActivePort and return its parsed content. */
async function discoverDevToolsPort(browser, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (browser.spawnError !== null) {
      throw new BrowserLaunchError('Chrome could not be spawned: ' + String(browser.spawnError.message ?? browser.spawnError), { cause: browser.spawnError })
    }
    if (browser.pid === undefined) {
      // spawn() returns a ChildProcess even when the executable is missing; the
      // 'error' event with the real reason arrives asynchronously.
      await sleep(50)
      if (browser.spawnError !== null) {
        throw new BrowserLaunchError('Chrome could not be spawned: ' + String(browser.spawnError.message ?? browser.spawnError), {
          cause: browser.spawnError,
          diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
        })
      }
      throw new BrowserLaunchError('Chrome could not be spawned: the launcher did not produce a process id', {
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
    if (browser.hasExited()) {
      const exitInfo = browser.exitInfo
      throw new BrowserLaunchError('Chrome exited before exposing its DevTools endpoint (code=' + String(exitInfo?.code) + ' signal=' + String(exitInfo?.signal) + ')', {
        diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
      })
    }
    const parsed = readDevToolsActivePort(browser.profileDir)
    if (parsed !== null) return parsed
    await sleep(100)
  }
  throw new BrowserLaunchError('Chrome did not expose a DevTools endpoint within ' + String(timeoutMs) + 'ms', {
    diagnostics: { stdoutTail: browser.stdoutTail(), stderrTail: browser.stderrTail() },
  })
}

/**
 * Launch one managed Chrome with a unique profile and a kernel-assigned
 * DevTools port, and verify endpoint ownership before returning.
 *
 * @param options - label, launcher, profile directory, timeouts and env.
 * @returns the ready managed browser.
 */
export async function launchManagedBrowser(options = {}) {
  return await ManagedBrowser.launch(options)
}

/** Read and validate the lease a parent runner passed to this driver. */
export async function attachBrowserFromEnv(options = {}) {
  const env = options.env ?? process.env
  const endpoint = env[ENDPOINT_ENV]
  if (typeof endpoint !== 'string' || endpoint.length === 0) return null
  const leasePath = env[LEASE_ENV]
  if (typeof leasePath !== 'string' || !existsSync(leasePath)) {
    throw new BrowserLaunchError('the parent runner passed ' + ENDPOINT_ENV + ' without a readable ownership lease (' + LEASE_ENV + ')')
  }
  const lease = readJson(leasePath)
  if (lease === null) throw new BrowserLaunchError('the browser ownership lease ' + leasePath + ' is not valid JSON')
  const expectedRunId = env[BROWSER_RUN_ID_ENV]
  if (typeof expectedRunId === 'string' && expectedRunId !== lease.runId) {
    throw new BrowserLaunchError('the browser lease run id ' + String(lease.runId) + ' does not match ' + BROWSER_RUN_ID_ENV + '=' + expectedRunId)
  }
  if (lease.endpoint !== endpoint) {
    throw new BrowserLaunchError('the passed endpoint ' + endpoint + ' does not match the lease endpoint ' + String(lease.endpoint))
  }
  const verification = await verifyDevToolsOwnership({
    endpoint: lease.endpoint,
    port: lease.port,
    browserWsPath: lease.browserWsPath,
    profileDir: lease.profileDir,
    expectedPid: lease.pid,
    expectedPgid: lease.pgid,
    timeoutMs: options.ownershipTimeoutMs ?? 10000,
  })
  if (!verification.ok) {
    throw new BrowserLaunchError('refusing the parent-provided CDP endpoint: ' + verification.reason, { verification, lease })
  }
  return new AttachedBrowser({
    label: options.label ?? 'driver',
    runId: lease.runId,
    port: lease.port,
    endpoint: lease.endpoint,
    profileDir: lease.profileDir,
    browserWsPath: lease.browserWsPath,
    pid: lease.pid,
    pgid: lease.pgid,
    ownerPidForVerification: lease.pid,
    leasePath,
    lease,
  })
}

/**
 * Acquire a browser for a driver: attach to the parent-owned endpoint when the
 * parent passed one, otherwise launch an owned browser (standalone driver runs).
 *
 * @param options - browser options; the ambient environment selects attach mode.
 * @returns the browser endpoint.
 */
export async function acquireBrowser(options = {}) {
  const attached = await attachBrowserFromEnv({ env: options.env ?? process.env, label: options.label, ownershipTimeoutMs: options.ownershipTimeoutMs })
  if (attached !== null) return attached
  return await launchManagedBrowser(options)
}

/**
 * Run one driver body with a browser that is always disposed afterwards.
 *
 * The original failure is preserved: a cleanup failure is appended to it, and
 * only a cleanup failure without an earlier error becomes a
 * BrowserCleanupError. Cleanup is never silently ignored.
 *
 * @param options - browser options.
 * @param main - driver body receiving the browser endpoint.
 * @returns the body result and the cleanup report.
 */
export async function withManagedBrowser(options, main) {
  const browser = await acquireBrowser(options)
  let failure = null
  let result
  try {
    result = await main(browser)
  } catch (error) {
    failure = error
  }
  const report = await browser.dispose()
  if (!report.ok) {
    const message = 'managed browser cleanup failed for ' + browser.label + ': ' + summarizeCleanupReport(report)
    if (failure !== null) {
      const original = String(failure && failure.message ? failure.message : failure)
      if (failure instanceof Error) {
        failure.message = original + '\n' + message
        failure.browserCleanup = report
        throw failure
      }
      throw new BrowserCleanupError(original + '\n' + message, report)
    }
    throw new BrowserCleanupError(message, report)
  }
  if (failure !== null) throw failure
  return { result, report }
}

/** Render one cleanup report as a short, machine-greppable line. */
export function summarizeCleanupReport(report) {
  if (report === null || report === undefined) return 'no cleanup report'
  const parts = [
    'outcome=' + String(report.outcome ?? CleanupOutcome.UNVERIFIABLE),
    'strategy=' + String(report.strategy),
    'mainExited=' + String(report.mainExited),
    'groupEmpty=' + String(report.processGroupEmpty),
    'endpointReleased=' + String(report.endpointReleased),
    'profileRemoved=' + String(report.profileRemoved),
    'leaseRemoved=' + String(report.leaseRemoved),
    'durationMs=' + String(report.durationMs),
  ]
  if (report.enumerationAvailable === false) parts.push('enumerationAvailable=false')
  if (report.exitCode !== null) parts.push('exitCode=' + String(report.exitCode))
  if (report.exitSignal !== null) parts.push('exitSignal=' + String(report.exitSignal))
  if (Array.isArray(report.residualPids) && report.residualPids.length > 0) parts.push('residualPids=' + report.residualPids.join('|'))
  if (Array.isArray(report.unverifiedPids) && report.unverifiedPids.length > 0) parts.push('unverifiedPids=' + report.unverifiedPids.join('|'))
  if (report.warnings.length > 0) parts.push('warnings=' + String(report.warnings.length))
  if (report.errors.length > 0) parts.push('errors=' + report.errors.join(' ; '))
  return parts.join(' ')
}

/**
 * Throw when one cleanup report does not prove a full release.
 * @param report - cleanup report.
 * @param label - resource label used in the error.
 */
export function assertCleanReport(report, label = 'browser') {
  if (report === null || report === undefined) throw new BrowserCleanupError(label + ': no cleanup report was produced', report)
  if (report.ok && report.outcome === CleanupOutcome.VERIFIED_CLEAN) return
  throw new BrowserCleanupError(label + ': ' + summarizeCleanupReport(report), report)
}

/** Terminate one tracked child process with a bounded TERM then KILL escalation. */
async function terminateTrackedChild(child, options = {}) {
  const label = options.label ?? 'child'
  const timeoutMs = options.timeoutMs ?? 10000
  if (child === null || child === undefined) return { label, exited: true, forced: false, code: null }
  if (child.pid === undefined) return { label, exited: true, forced: false, code: null, signal: null, spawnFailed: true }
  if (child.exitCode !== null || child.signalCode !== null) {
    return { label, exited: true, forced: false, code: child.exitCode, signal: child.signalCode }
  }
  let settled = false
  let onExit = null
  const exited = new Promise(resolve => {
    onExit = (code, signal) => {
      settled = true
      resolve({ code, signal })
    }
    child.once('exit', onExit)
  })
  /**
   * Wait for the exit event with a bounded timer that is always cleared, so a
   * successful termination never leaves a live timer behind.
   */
  const waitForExit = async (budgetMs) => {
    let timer = null
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve(null), Math.max(0, budgetMs))
    })
    const result = await Promise.race([exited, timeout])
    if (timer !== null) clearTimeout(timer)
    return result
  }
  try { child.kill('SIGTERM') } catch { /* already gone */ }
  await waitForExit(Math.min(2000, timeoutMs))
  if (!settled) {
    try { child.kill('SIGKILL') } catch { /* already gone */ }
    await waitForExit(Math.min(2000, Math.max(0, timeoutMs - 2000)))
  }
  if (!settled && onExit !== null) child.removeListener('exit', onExit)
  return { label, exited: child.exitCode !== null || child.signalCode !== null, forced: !settled, code: child.exitCode, signal: child.signalCode }
}

/** The tokenized client URL every real Web Host prints once it is ready. */
export const HOST_READY_PATTERN = /https?:\/\/[^\s]+[?&]token=[^\s]+/u

/** Error raised when a run-owned Host child cannot be spawn or does not become ready. */
export class HostStartError extends Error {
  /**
   * @param message - human-readable reason.
   * @param details - bounded host details, including the release report.
   */
  constructor(message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'HostStartError'
    this.details = details
  }
}

/**
 * One Host child owned by a RunContext.
 *
 * The ChildProcess is registered with the run context immediately after spawn,
 * so a SIGINT/SIGTERM during the ready wait still terminates it. stdout/stderr
 * are consumed into bounded tails so a chatty or stuck Host can never block on a
 * full pipe, and the ready timer and poll timer are always released.
 */
export class ManagedHost {
  #stdout
  #stderr
  #exitInfo = null
  #error = null

  /**
   * @param state - label, ChildProcess, port and log limit.
   */
  constructor(state) {
    this.label = state.label ?? 'host'
    this.child = state.child
    this.pid = this.child.pid
    this.port = state.port ?? null
    this.url = null
    this.startedAt = Date.now()
    this.logLimit = state.logLimit ?? 128 * 1024
    this.#stdout = new BoundedTail()
    this.#stderr = new BoundedTail()
    const child = state.child
    child.stdout?.on('data', chunk => this.#stdout.push(chunk))
    child.stderr?.on('data', chunk => this.#stderr.push(chunk))
    child.once('exit', (code, signal) => {
      this.#exitInfo = { code, signal }
    })
    child.once('error', (error) => {
      this.#error = error
    })
  }

  /** Whether the Host child has been observed exiting or failing to spawn. */
  get exited() {
    return this.#exitInfo !== null || this.#error !== null || this.pid === undefined
  }

  /** The final exit status, when observed. */
  get exitInfo() {
    return this.#exitInfo
  }

  /** The spawn error, when the process never started. */
  get spawnError() {
    return this.#error
  }

  /** Bounded captured stdout tail. */
  stdoutTail(limit = 4096) {
    return this.#stdout.tail(limit)
  }

  /** Bounded captured stderr tail. */
  stderrTail(limit = 4096) {
    return this.#stderr.tail(limit)
  }

  /** Bounded combined log used for evidence and diagnostics. */
  log() {
    const combined = this.#stdout.text + this.#stderr.text
    return combined.length <= this.logLimit ? combined : combined.slice(-this.logLimit)
  }

  /**
   * Wait for the tokenized client URL, with every timer released on all paths.
   *
   * @param options - ready pattern, timeout, poll interval and abort probe.
   * @returns the ready URL.
   * @throws HostStartError when the Host exits, fails to spawn, the run is
   *   interrupted or the timeout expires.
   */
  waitForReady(options = {}) {
    const pattern = options.pattern ?? HOST_READY_PATTERN
    const timeoutMs = Math.max(100, options.timeoutMs ?? 60000)
    const pollIntervalMs = Math.max(20, options.pollIntervalMs ?? 100)
    const isAborted = typeof options.isAborted === 'function' ? options.isAborted : () => false
    const label = this.label
    const self = this
    if (this.exited) {
      const exit = this.#exitInfo
      return Promise.reject(new HostStartError(
        'the ' + label + ' Host exited before printing its tokenized URL' + (exit === null ? '' : ' (code=' + String(exit.code) + ' signal=' + String(exit.signal) + ')'),
        { diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      ))
    }
    return new Promise((resolveReady, rejectReady) => {
      let finished = false
      let timer = null
      let poll = null
      const finish = (fn, value) => {
        if (finished) return
        finished = true
        if (timer !== null) clearTimeout(timer)
        if (poll !== null) clearInterval(poll)
        this.child.removeListener('exit', onExit)
        this.child.removeListener('error', onError)
        fn(value)
      }
      const onExit = (code, signal) => finish(rejectReady, new HostStartError(
        'the ' + label + ' Host exited before printing its tokenized URL (code=' + String(code) + ' signal=' + String(signal) + ')',
        { diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      ))
      const onError = (error) => finish(rejectReady, new HostStartError(
        'the ' + label + ' Host could not be spawned: ' + String(error && error.message ? error.message : error),
        { cause: error, diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      ))
      const scan = () => {
        if (finished) return
        if (isAborted()) {
          finish(rejectReady, new HostStartError('the run was interrupted before the ' + label + ' Host printed its tokenized URL'))
          return
        }
        const match = pattern.exec(self.log())
        if (match !== null) finish(resolveReady, match[0].trim())
      }
      this.child.once('exit', onExit)
      this.child.once('error', onError)
      poll = setInterval(scan, pollIntervalMs)
      scan()
      timer = setTimeout(() => finish(rejectReady, new HostStartError(
        'the ' + label + ' Host did not print a tokenized URL within ' + String(timeoutMs) + 'ms',
        { diagnostics: { stdoutTail: this.stdoutTail(), stderrTail: this.stderrTail() } },
      )), timeoutMs)
    })
  }
}

/** One runner-owned browser run: registry, browser list and bounded shutdown. */
export class RunContext {
  #browsers = new Set()
  #children = new Map()
  #shutdownPromise = null
  #signalHandlerDisposer = null
  #shuttingDown = false
  #hostCleanupPaths = new Map()

  /** @param options - label, registry root and evidence summary path. */
  constructor(options = {}) {
    this.label = options.label ?? 'e2e'
    this.runId = options.runId ?? newRunId(this.label)
    this.registryRoot = options.registryRoot ?? defaultRegistryRoot()
    this.runDir = join(this.registryRoot, 'run-' + this.runId)
    this.summaryPath = options.summaryPath ?? null
    this.startedAt = new Date().toISOString()
    this.closed = false
    mkdirSync(this.runDir, { recursive: true })
    writeJsonAtomic(join(this.runDir, 'run.json'), {
      schemaVersion: 1,
      runId: this.runId,
      ownerPid: process.pid,
      label: this.label,
      startedAt: this.startedAt,
    })
  }

  /** Environment every child of this runner should inherit. */
  childEnv(extra = {}) {
    return {
      ...extra,
      [RUN_ID_ENV]: this.runId,
      [RUN_DIR_ENV]: this.runDir,
      [OWNER_PID_ENV]: String(process.pid),
      [REGISTRY_ROOT_ENV]: this.registryRoot,
    }
  }

  /**
   * Launch one browser owned by this run.
   * @param label - phase label.
   * @param options - launch options (profileDir, env, timeouts).
   * @returns the managed browser.
   */
  async launchBrowser(label, options = {}) {
    if (this.closed) throw new Error('run context ' + this.runId + ' is already shut down')
    const browser = await launchManagedBrowser({
      label,
      registryRoot: this.registryRoot,
      rootRunId: this.runId,
      rootRunDir: this.runDir,
      ownerPid: process.pid,
      ...options,
    })
    this.#browsers.add(browser)
    return browser
  }

  /** Build the child environment that attaches a driver to one owned browser. */
  envForBrowser(browser, extra = {}) {
    return { ...this.childEnv(extra), ...browser.envForChild() }
  }

  /** Track one child process so shutdown can terminate it if it outlives its phase. */
  trackChild(child, label = 'child') {
    this.#children.set(child, { label, startedAt: Date.now() })
    child.once('exit', () => this.#children.delete(child))
    return child
  }

  /** Stop tracking one child that was awaited normally. */
  untrackChild(child) {
    this.#children.delete(child)
  }


  /**
   * Spawn one Host child owned by this run and wait for its tokenized URL.
   *
   * The context must exist before the spawn: the ChildProcess is registered
   * immediately, so the installed SIGINT/SIGTERM handler covers the ready wait.
   * On any failure the Host is terminated (TERM then KILL), the port release is
   * probed, the requested temporary paths are removed and a release report is
   * attached to the thrown error. Only this run's Host is ever touched.
   *
   * @param options - label, command, args, cwd, env, port, ready pattern,
   *   readyTimeoutMs, cleanupPaths and stop timeout.
   * @returns the ready managed Host.
   * @throws HostStartError when the Host never becomes ready.
   */
  async startHost(options = {}) {
    if (this.closed) throw new Error('run context ' + this.runId + ' is already shut down')
    const label = options.label ?? 'host'
    const port = options.port ?? await freeTcpPort()
    let child
    try {
      child = spawn(options.command, options.args ?? [], {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
      })
    } catch (error) {
      throw new HostStartError('the ' + label + ' Host could not be spawned: ' + String(error && error.message ? error.message : error), { cause: error })
    }
    const host = new ManagedHost({ label, child, port, logLimit: options.logLimit })
    // Register before any await: a signal during the ready wait must own it.
    this.trackChild(child, label)
    this.#hostCleanupPaths.set(child, options.cleanupPaths ?? [])
    try {
      host.url = await host.waitForReady({
        pattern: options.readyPattern,
        timeoutMs: options.readyTimeoutMs,
        pollIntervalMs: options.pollIntervalMs,
        isAborted: () => this.#shuttingDown,
      })
      return host
    } catch (error) {
      if (this.#shuttingDown) {
        // The signal-driven shutdown already owns this Host; racing it here
        // could exit the process between termination and temporary-path removal.
        throw error
      }
      const report = await this.#releaseHost(host, {
        cleanupPaths: options.cleanupPaths ?? [],
        timeoutMs: options.stopTimeoutMs,
      })
      error.details = {
        ...(error.details ?? {}),
        report,
        outcome: report.outcome,
      }
      throw error
    }
  }

  /**
   * Stop one run-owned Host, confirm its port and process release, and stop
   * tracking it. A Host this context does not own is never touched.
   *
   * @param host - the managed Host returned by startHost.
   * @param options - cleanup paths and stop timeout.
   * @returns the bounded release report.
   */
  async stopHost(host, options = {}) {
    if (host === null || host === undefined) {
      return { label: null, pid: null, processExited: true, portReleased: true, removedPaths: [], errors: [], outcome: CleanupOutcome.VERIFIED_CLEAN }
    }
    const report = await this.#releaseHost(host, {
      cleanupPaths: options.cleanupPaths ?? [],
      timeoutMs: options.stopTimeoutMs,
    })
    return report
  }

  /** Terminate one owned Host, confirm the port release and remove temporary paths. */
  async #releaseHost(host, options = {}) {
    const report = {
      label: host.label,
      pid: host.pid ?? null,
      port: host.port ?? null,
      processExited: false,
      exitCode: null,
      exitSignal: null,
      portReleased: true,
      removedPaths: [],
      errors: [],
      diagnostics: null,
      outcome: CleanupOutcome.VERIFIED_CLEAN,
    }
    const termination = await terminateTrackedChild(host.child, { label: host.label, timeoutMs: options.timeoutMs ?? 10000 })
    this.untrackChild(host.child)
    this.#hostCleanupPaths.delete(host.child)
    report.processExited = termination.exited
    report.exitCode = termination.code ?? null
    report.exitSignal = termination.signal ?? null
    if (!report.processExited) report.errors.push('the ' + host.label + ' Host process ' + String(host.pid) + ' is still alive after TERM and KILL')
    if (host.port !== null && host.port !== undefined) {
      report.portReleased = await waitForPortReleased(host.port, Math.min(5000, Math.max(1000, options.timeoutMs ?? 5000)))
      if (!report.portReleased) report.errors.push('the ' + host.label + ' Host port ' + String(host.port) + ' still accepts connections')
    }
    for (const path of options.cleanupPaths ?? []) {
      try {
        rmSync(path, { recursive: true, force: true })
        report.removedPaths.push(path)
      } catch (error) {
        report.errors.push('the temporary path ' + path + ' could not be removed: ' + String(error && error.message ? error.message : error))
      }
    }
    report.diagnostics = { stdoutTail: host.stdoutTail(2000), stderrTail: host.stderrTail(2000) }
    report.outcome = report.processExited && report.portReleased && report.errors.length === 0
      ? CleanupOutcome.VERIFIED_CLEAN
      : CleanupOutcome.RESIDUAL
    report.ok = report.outcome === CleanupOutcome.VERIFIED_CLEAN
    report.summary = 'host=' + host.label + ' outcome=' + report.outcome + ' pid=' + String(host.pid) + ' port=' + String(host.port) + ' portReleased=' + String(report.portReleased)
    return report
  }

  /** Reap the leases of this run directory (used at shutdown). */
  async reapRun(options = {}) {
    return await reapRunDir(this.runDir, { force: true, ...options })
  }

  /** Dispose owned browsers, terminate leftover children, reap leases and remove the run dir. */
  async shutdown(options = {}) {
    if (this.#shutdownPromise !== null) return await this.#shutdownPromise
    this.#shutdownPromise = this.#shutdownInternal(options)
    return await this.#shutdownPromise
  }

  /** The bounded shutdown pipeline. */
  async #shutdownInternal(options) {
    this.#shuttingDown = true
    const reports = []
    for (const browser of [...this.#browsers].reverse()) {
      reports.push(await browser.dispose({ cleanupTimeoutMs: options.cleanupTimeoutMs }))
    }
    this.#browsers.clear()
    const terminated = []
    for (const [child, meta] of [...this.#children]) {
      const cleanupPaths = [...(this.#hostCleanupPaths.get(child) ?? [])]
      const entry = await terminateTrackedChild(child, { label: meta.label, timeoutMs: options.childTimeoutMs ?? 5000 })
      const removedPaths = []
      for (const path of cleanupPaths) {
        try {
          rmSync(path, { recursive: true, force: true })
          removedPaths.push(path)
        } catch (error) {
          entry.cleanupError = 'the temporary path ' + path + ' could not be removed: ' + String(error && error.message ? error.message : error)
        }
      }
      if (removedPaths.length > 0) entry.removedPaths = removedPaths
      terminated.push(entry)
    }
    this.#children.clear()
    this.#hostCleanupPaths.clear()
    const reaped = await this.reapRun({ maxAgeMs: 0, force: true })
    const result = {
      label: this.label,
      runId: this.runId,
      runDir: this.runDir,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      reports,
      terminated,
      reaped,
      ok: reports.every(report => report.ok)
        && terminated.every(entry => entry.exited && entry.cleanupError === undefined)
        && reaped.every(entry => entry.status === 'reaped' || entry.status === 'metadata-only'),
    }
    if (this.summaryPath !== null) {
      try {
        writeJsonAtomic(this.summaryPath, { ...result, reports: reports.map(boundedReport) })
      } catch {
        // Evidence writing is best effort; cleanup evidence also goes to stderr.
      }
    }
    try {
      const leftover = readdirSync(this.runDir)
      const leasesLeft = leftover.some(entry => entry.endsWith(LEASE_SUFFIX))
      if (!leasesLeft) rmSync(this.runDir, { recursive: true, force: true })
    } catch {
      // The directory may already be gone; that is the desired state.
    }
    this.closed = true
    this.removeSignalHandlers()
    return result
  }

  /** Install bounded SIGINT/SIGTERM cleanup for this run. */
  installSignalHandlers(options = {}) {
    if (this.#signalHandlerDisposer !== null) return this.#signalHandlerDisposer
    const onSignal = (signal) => {
      if (this.#shuttingDown) return
      this.#shuttingDown = true
      // A pending startHost/waitForReady rejection is expected while this
      // handler tears the run down; the process exit code stays authoritative.
      process.on('unhandledRejection', () => {})
      console.error('[e2e-browser] received ' + signal + '; releasing run ' + this.runId + ' (browsers, children, profiles)')
      this.shutdown({ cleanupTimeoutMs: options.cleanupTimeoutMs ?? 15000, childTimeoutMs: options.childTimeoutMs ?? 5000 }).then((result) => {
        console.error('[e2e-browser] signal cleanup ' + this.runId + ': ' + (result.ok ? 'PASS' : 'FAIL') + ' ' + JSON.stringify({
          reports: result.reports.map(report => report.summary),
          terminated: result.terminated,
          reaped: result.reaped.map(entry => ({ runId: entry.runId, status: entry.status })),
        }))
        process.exit(signal === 'SIGINT' ? 130 : 143)
      }, (error) => {
        console.error('[e2e-browser] signal cleanup failed: ' + String(error && error.stack ? error.stack : error))
        process.exit(1)
      })
    }
    const onInt = () => onSignal('SIGINT')
    const onTerm = () => onSignal('SIGTERM')
    process.once('SIGINT', onInt)
    process.once('SIGTERM', onTerm)
    this.#signalHandlerDisposer = () => {
      process.removeListener('SIGINT', onInt)
      process.removeListener('SIGTERM', onTerm)
      this.#signalHandlerDisposer = null
    }
    return this.#signalHandlerDisposer
  }

  /** Remove the signal handlers without shutting the run down. */
  removeSignalHandlers() {
    if (this.#signalHandlerDisposer !== null) this.#signalHandlerDisposer()
  }

  /** Whether a shutdown is currently in progress. */
  get shuttingDown() {
    return this.#shuttingDown
  }
}

/** Build the bounded view of one report stored as evidence. */
function boundedReport(report) {
  if (report === null || report === undefined) return null
  return {
    label: report.label,
    runId: report.runId,
    rootRunId: report.rootRunId,
    pid: report.pid,
    pgid: report.pgid,
    port: report.port,
    endpoint: report.endpoint,
    profileDir: report.profileDir,
    outcome: report.outcome,
    strategy: report.strategy,
    enumerationAvailable: report.enumerationAvailable,
    unverifiedPids: report.unverifiedPids,
    attempts: report.attempts,
    warnings: report.warnings,
    errors: report.errors,
    mainExited: report.mainExited,
    exitCode: report.exitCode,
    exitSignal: report.exitSignal,
    processGroupEmpty: report.processGroupEmpty,
    residualPids: report.residualPids,
    endpointReleased: report.endpointReleased,
    profileRemoved: report.profileRemoved,
    leaseRemoved: report.leaseRemoved,
    timedOut: report.timedOut,
    durationMs: report.durationMs,
    preserved: report.preserved ?? null,
    remaining: report.remaining ?? null,
    ok: report.ok,
    summary: report.summary,
    diagnostics: report.diagnostics,
  }
}

/** Export the bounded report helper for evidence bundles. */
export function cleanupReportForEvidence(report) {
  return boundedReport(report)
}

/**
 * Adopt the durable process records of one lease.
 *
 * A schema v2 lease records the identity snapshot taken at launch. A legacy
 * schema v1 lease (or a preserved lease written before identity snapshots) only
 * carries a pid; that record is adopted with a null creation time and therefore
 * must re-prove itself through the run marker before it can be signalled.
 *
 * @param lease - parsed lease record.
 * @returns the process records, main first.
 */
function leaseProcessRecords(lease) {
  const token = typeof lease.profileDir === 'string' && lease.profileDir.length > 0 ? lease.profileDir : null
  const records = []
  const main = lease.mainProcess
  if (main !== null && typeof main === 'object' && Number.isInteger(main.pid) && main.pid > 0) {
    records.push({
      pid: main.pid,
      startTime: typeof main.startTime === 'string' ? main.startTime : null,
      token: typeof main.token === 'string' && main.token.length > 0 ? main.token : token,
      origin: 'main',
    })
  } else if (Number.isInteger(lease.pid) && lease.pid > 0) {
    records.push({ pid: lease.pid, startTime: null, token, origin: 'main' })
  }
  for (const entry of Array.isArray(lease.processes) ? lease.processes : []) {
    if (entry === null || typeof entry !== 'object') continue
    if (!Number.isInteger(entry.pid) || entry.pid <= 0) continue
    if (records.some(record => record.pid === entry.pid)) continue
    records.push({
      pid: entry.pid,
      startTime: typeof entry.startTime === 'string' ? entry.startTime : null,
      token: typeof entry.token === 'string' && entry.token.length > 0 ? entry.token : token,
      origin: 'descendant',
    })
  }
  return records
}

/**
 * Prove that one lease still describes a browser this repository owns.
 *
 * The proof is the Run ID marker, the recorded process instance identities
 * (creation time and/or run marker in the command line), the recorded process
 * group and the DevToolsActivePort. A bare pid from a historical lease never
 * proves ownership: if the recorded instance cannot be re-proven, or the
 * platform cannot enumerate processes, the result is not ok and the reaper only
 * reports it.
 *
 * @param lease - the parsed lease record with `__leasePath` set.
 * @param options - process inspector.
 * @returns the ownership proof used by every reaper.
 */
export function proveLeaseOwnership(lease, options = {}) {
  const inspector = options.processInspector ?? options.inspector ?? createSystemProcessInspector()
  const problems = []
  const unavailable = []
  if (lease.schemaVersion !== 1 && lease.schemaVersion !== LEASE_SCHEMA_VERSION) {
    problems.push('unsupported lease schema version ' + String(lease.schemaVersion))
  }
  const profileDir = typeof lease.profileDir === 'string' ? lease.profileDir : ''
  const pgid = Number.isInteger(lease.pgid) && lease.pgid > 0 ? lease.pgid : lease.pid
  const group = inspector.listGroup(pgid)
  if (!Number.isInteger(lease.pid) || lease.pid <= 0) problems.push('the lease has no recorded process identity yet (launch intent)')
  const expectsEndpoint = lease.state === undefined || lease.state === 'ready'
  if (expectsEndpoint && (!Number.isInteger(lease.port) || lease.port <= 0)) problems.push('lease has no valid DevTools port')
  if (profileDir.length === 0 || !profileDir.startsWith(tmpdir())) problems.push('profile directory is outside the temporary root')
  if (typeof lease.rootRunDir === 'string' && typeof lease.__leasePath === 'string' && dirname(lease.__leasePath) !== lease.rootRunDir) {
    problems.push('the lease is registered outside its root run directory')
  }
  const marker = profileDir.length > 0 ? readJson(join(profileDir, OWNER_MARKER)) : null
  if (marker === null) problems.push('the ownership marker is missing from the profile directory')
  else if (marker.runId !== lease.runId) problems.push('the ownership marker names a different run id')
  if (group.available === false) unavailable.push(group.reason ?? 'process group enumeration is unavailable')
  const ownership = new ProcessOwnership({
    inspector,
    signalSink: options.signalSink,
    pgid: Number.isInteger(pgid) && pgid > 0 ? pgid : null,
    token: profileDir.length > 0 ? profileDir : null,
    label: 'lease ' + String(lease.runId),
  })
  let main = null
  for (const record of leaseProcessRecords(lease)) {
    if (record.origin === 'main' && main === null) main = ownership.adoptMain(record)
    else ownership.adopt(record)
  }
  const mainVerification = main === null
    ? { status: UNKNOWN, record: null, reason: 'the lease has no main process record' }
    : ownership.verify(main.pid)
  const mainAlive = mainVerification.status === VERIFIED || mainVerification.status === UNVERIFIED || mainVerification.status === UNVERIFIABLE
  if (mainVerification.status === UNVERIFIED || mainVerification.status === UNVERIFIABLE) {
    problems.push(mainVerification.reason ?? 'the recorded process instance cannot be re-proven')
  }
  if (mainVerification.status === VERIFIED && group.available && !group.pids.includes(main.pid)) {
    problems.push('the lease pid is not the recorded process group leader')
  }
  const matching = profileDir.length > 0 ? inspector.listMatching(profileDir) : { available: false, matches: [], reason: 'the lease has no profile marker' }
  if (matching.available === false) unavailable.push(matching.reason ?? 'command line matching is unavailable')
  const matchingPids = matching.matches.map(match => match.pid)
  if (mainVerification.status === VERIFIED && matching.available && !matchingPids.includes(main.pid)) {
    problems.push('the live main pid does not carry this profile directory on its command line')
  }
  if (!mainAlive && group.available && group.pids.length > 0) {
    const groupProven = group.pids.every(pid => ownership.verify(pid).status === VERIFIED || matchingPids.includes(pid))
    if (!groupProven) problems.push('no process group member proves this profile directory')
  }
  const devtools = profileDir.length > 0 ? readDevToolsActivePort(profileDir) : null
  if (devtools !== null && devtools.port !== lease.port) {
    problems.push('DevToolsActivePort names port ' + String(devtools.port) + ' but the lease says ' + String(lease.port))
  }
  return {
    ok: problems.length === 0 && unavailable.length === 0,
    mainAlive,
    mainVerification,
    groupAvailable: group.available,
    groupPids: group.available ? group.pids : [],
    matching: matchingPids,
    problems,
    unavailableProblems: unavailable,
    devToolsActivePort: devtools,
    ownership,
  }
}

/** Remove one lease file and its profile directory after a verified clean reap. */
function cleanReapedArtifacts(lease) {
  const errors = []
  if (typeof lease.profileDir === 'string' && lease.profileDir.startsWith(tmpdir())) {
    try {
      rmSync(lease.profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    } catch (error) {
      errors.push(String(error && error.message ? error.message : error))
    }
  }
  if (typeof lease.__leasePath === 'string') {
    try { rmSync(lease.__leasePath, { force: true }) } catch (error) { errors.push(String(error && error.message ? error.message : error)) }
  }
  return errors
}

/** Keep a lease as the ownership proof when a reap did not verify clean. */
function preserveLeaseCleanup(lease, details) {
  if (typeof lease.__leasePath !== 'string') return
  try {
    const existing = readJson(lease.__leasePath)
    if (existing === null || typeof existing !== 'object') return
    const state = details.outcome === CleanupOutcome.UNVERIFIABLE
      ? 'unverifiable'
      : details.outcome === CleanupOutcome.CLEANUP_ERROR
        ? 'cleanup-error'
        : 'residual'
    writeJsonAtomic(lease.__leasePath, {
      ...existing,
      state,
      cleanup: {
        ...(existing.cleanup ?? {}),
        outcome: details.outcome,
        at: new Date().toISOString(),
        reason: details.reason ?? null,
        residualPids: details.residualPids ?? [],
        unverifiedPids: details.unverifiedPids ?? [],
        attempts: details.attempts ?? [],
        errors: details.errors ?? [],
      },
      updatedAt: new Date().toISOString(),
    })
  } catch {
    // The previous lease file remains the last durable ownership proof.
  }
}

/** Wait until one process group is empty. Returns whether it is empty. */
async function waitForGroupGone(inspector, pgid, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  while (true) {
    const group = inspector.listGroup(pgid)
    if (group.available === false) return false
    if (group.pids.length === 0) return true
    if (Date.now() >= deadline) return false
    await sleep(100)
  }
}

/**
 * Reap one run directory: every lease whose browser is provably this
 * repository's is terminated (TERM then KILL on the recorded process group, with
 * the process instance identity re-verified immediately before each escalation)
 * and its profile removed. Unverifiable leases are reported, never killed, and
 * keep their lease, profile and diagnostic as the proof a later reap needs.
 *
 * @param runDir - run registry directory.
 * @param options - age guard, force flag, process inspector and signal sink.
 * @returns one result entry per lease.
 */
export async function reapRunDir(runDir, options = {}) {
  const inspector = options.processInspector ?? options.inspector ?? createSystemProcessInspector()
  const signalSink = options.signalSink ?? createSystemSignalSink()
  const results = []
  if (!existsSync(runDir)) return results
  let entries
  try {
    entries = readdirSync(runDir)
  } catch {
    return results
  }
  for (const entry of entries) {
    if (!entry.endsWith(LEASE_SUFFIX)) continue
    const leasePath = join(runDir, entry)
    const lease = readJson(leasePath)
    if (lease === null) {
      results.push({ leasePath, runId: null, status: 'unverified', outcome: CleanupOutcome.UNVERIFIABLE, reason: 'the lease file is not valid JSON' })
      continue
    }
    lease.__leasePath = leasePath
    const createdAt = Date.parse(lease.createdAt ?? '') || 0
    if (options.maxAgeMs !== undefined && options.maxAgeMs > 0 && Date.now() - createdAt < options.maxAgeMs) {
      results.push({ leasePath, runId: lease.runId, status: 'skipped', outcome: null, reason: 'younger than maxAgeMs' })
      continue
    }
    const ownerPid = lease.ownerPid
    if (!options.force && isPidAlive(ownerPid)) {
      results.push({ leasePath, runId: lease.runId, status: 'skipped', outcome: null, reason: 'owning run ' + String(ownerPid) + ' is still alive' })
      continue
    }
    const proof = proveLeaseOwnership(lease, { inspector, signalSink })
    if (!proof.ok) {
      const noLive = proof.mainVerification.status === EXITED && proof.groupAvailable && proof.groupPids.length === 0
      const profileGone = typeof lease.profileDir !== 'string' || !existsSync(lease.profileDir)
      if (noLive && profileGone && proof.unavailableProblems.length === 0) {
        const errors = cleanReapedArtifacts(lease)
        const outcome = errors.length === 0 ? CleanupOutcome.VERIFIED_CLEAN : CleanupOutcome.CLEANUP_ERROR
        if (outcome !== CleanupOutcome.VERIFIED_CLEAN) preserveLeaseCleanup(lease, { outcome, reason: proof.problems.join('; '), errors })
        results.push({ leasePath, runId: lease.runId, status: outcome === CleanupOutcome.VERIFIED_CLEAN ? 'metadata-only' : 'unverified', outcome, reason: proof.problems.join('; '), errors })
      } else {
        const outcome = proof.unavailableProblems.length > 0 ? CleanupOutcome.UNVERIFIABLE : CleanupOutcome.RESIDUAL
        const reason = [...proof.problems, ...proof.unavailableProblems].join('; ')
        preserveLeaseCleanup(lease, { outcome, reason, residualPids: proof.groupPids })
        results.push({
          leasePath,
          runId: lease.runId,
          status: 'unverified',
          outcome,
          reason,
          pid: lease.pid,
          profileDir: lease.profileDir,
          residualPids: proof.groupPids,
          unavailableProblems: proof.unavailableProblems,
        })
      }
      continue
    }
    const pgid = Number.isInteger(lease.pgid) && lease.pgid > 0 ? lease.pgid : lease.pid
    const ownership = proof.ownership
    const attempts = []
    const signal = (name) => {
      const decision = ownership.escalate(name)
      attempts.push({
        signal: name,
        mode: decision.mode,
        pids: decision.signalledPids,
        unknownPids: decision.unknownPids,
        unverifiedPids: decision.unverifiedPids,
        enumerationAvailable: decision.enumerationAvailable,
      })
      return decision
    }
    signal('SIGTERM')
    const termGone = await waitForGroupGone(inspector, pgid, options.termTimeoutMs ?? 2000)
    if (!termGone) {
      signal('SIGKILL')
      await waitForGroupGone(inspector, pgid, options.killTimeoutMs ?? 2000)
    }
    const audit = ownership.audit()
    const residualPids = audit.groupPids
    let errors = []
    let status = 'residual'
    let outcome = CleanupOutcome.RESIDUAL
    if (audit.enumerationAvailable === false) {
      outcome = CleanupOutcome.UNVERIFIABLE
    } else if (residualPids.length === 0) {
      errors = cleanReapedArtifacts(lease)
      if (errors.length === 0) {
        outcome = CleanupOutcome.VERIFIED_CLEAN
        status = 'reaped'
      } else {
        outcome = CleanupOutcome.CLEANUP_ERROR
      }
    }
    if (outcome !== CleanupOutcome.VERIFIED_CLEAN) {
      preserveLeaseCleanup(lease, { outcome, residualPids, unverifiedPids: audit.unverifiedPids, attempts, errors })
    }
    results.push({
      leasePath,
      runId: lease.runId,
      status,
      outcome,
      pid: lease.pid,
      pgid,
      profileDir: lease.profileDir,
      attempts,
      residualPids,
      unverifiedPids: audit.unverifiedPids,
      errors,
    })
  }
  return results
}

/**
 * Reap every stale run under a registry root (the targeted recovery for a
 * parent killed with SIGKILL). Runs whose owner is alive are skipped unless
 * force; only provably owned browsers are signalled and only a verified clean
 * reap deletes the profile and the lease.
 *
 * @param options - registry root, age guard, force flag, process inspector and signal sink.
 * @returns a bounded summary of every run and lease considered.
 */
export async function reapStaleBrowserRuns(options = {}) {
  const registryRoot = options.registryRoot ?? defaultRegistryRoot()
  const inspector = options.processInspector ?? options.inspector ?? createSystemProcessInspector()
  const signalSink = options.signalSink ?? createSystemSignalSink()
  const summary = {
    registryRoot,
    scannedRuns: 0,
    reaped: [],
    skipped: [],
    unverified: [],
    removedRunDirs: [],
    outcomes: {
      [CleanupOutcome.VERIFIED_CLEAN]: 0,
      [CleanupOutcome.RESIDUAL]: 0,
      [CleanupOutcome.UNVERIFIABLE]: 0,
      [CleanupOutcome.CLEANUP_ERROR]: 0,
    },
    ok: true,
  }
  if (!existsSync(registryRoot)) return summary
  let entries
  try {
    entries = readdirSync(registryRoot)
  } catch {
    return summary
  }
  for (const entry of entries) {
    if (!entry.startsWith('run-') && !entry.startsWith('standalone-')) continue
    const runDir = join(registryRoot, entry)
    const meta = readJson(join(runDir, 'run.json'))
    summary.scannedRuns += 1
    if (meta !== null) {
      const age = Date.now() - (Date.parse(meta.startedAt ?? '') || 0)
      if (options.maxAgeMs !== undefined && options.maxAgeMs > 0 && age < options.maxAgeMs) {
        summary.skipped.push({ runDir, runId: meta.runId, reason: 'younger than maxAgeMs' })
        continue
      }
      if (!options.force && isPidAlive(meta.ownerPid)) {
        summary.skipped.push({ runDir, runId: meta.runId, reason: 'owning run ' + String(meta.ownerPid) + ' is alive' })
        continue
      }
    }
    const results = await reapRunDir(runDir, { ...options, inspector, signalSink })
    for (const result of results) {
      if (result.outcome !== null && result.outcome !== undefined) summary.outcomes[result.outcome] += 1
      if (result.status === 'reaped' || result.status === 'metadata-only') summary.reaped.push(result)
      else if (result.status === 'unverified' || result.status === 'residual') summary.unverified.push(result)
      else summary.skipped.push(result)
    }
    try {
      const leftover = readdirSync(runDir)
      const leasesLeft = leftover.some(item => item.endsWith(LEASE_SUFFIX))
      const ownerGone = meta === null || !isPidAlive(meta.ownerPid) || options.force === true
      if (!leasesLeft && ownerGone) {
        rmSync(runDir, { recursive: true, force: true })
        summary.removedRunDirs.push(runDir)
      }
    } catch {
      // Directory already gone; nothing to remove.
    }
  }
  summary.ok = summary.unverified.length === 0
  return summary
}

/** Spawn one child process tracked by a run context; awaits its exit with an optional timeout. */
function spawnTracked(context, options) {
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env ?? {}) },
    stdio: options.stdio ?? 'inherit',
  })
  if (context !== null && context !== undefined) context.trackChild(child, options.label ?? 'child')
  return child
}

/** Wait for one child process, optionally enforcing a timeout and killing it on expiry. */
async function waitForTrackedChild(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return { code: child.exitCode, signal: child.signalCode, timedOut: false }
  }
  const exit = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal, timedOut: false }))
  })
  if (!timeoutMs || timeoutMs <= 0) return await exit
  let timer = null
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ code: null, signal: null, timedOut: true }), timeoutMs)
  })
  const result = await Promise.race([exit, timeout])
  if (timer !== null) clearTimeout(timer)
  return result
}

/**
 * Run one child of a runner with bounded lifetime and cleanup.
 *
 * The child is registered with the run context so a runner-level SIGINT or
 * SIGTERM terminates it even while it is awaited; on a timeout it is escalated
 * to SIGKILL and the call rejects with the timeout reason instead of hanging.
 *
 * @param context - the owning run context (or null).
 * @param options - command, args, cwd, env, stdio, label and timeout.
 * @returns the exit status.
 */
export async function runChildProcess(context, options) {
  const label = options.label ?? 'child'
  const child = spawnTracked(context, options)
  const result = await waitForTrackedChild(child, options.timeoutMs ?? 0)
  if (context !== null && context !== undefined) context.untrackChild(child)
  if (result.timedOut === true) {
    await terminateTrackedChild(child, { label, timeoutMs: 5000 })
    throw new Error(label + ' exceeded its ' + String(options.timeoutMs) + 'ms timeout and was terminated')
  }
  return result
}

/** Return a failure description when a cleanup report does not prove a full release. */
export function describeCleanupFailure(report, label = 'browser') {
  if (report !== null && report !== undefined && report.ok === true) return null
  return 'the managed browser resources are fully released (' + label + '): false — ' + summarizeCleanupReport(report)
}

/** Create one runner-owned browser run. */
export function createRunContext(options = {}) {
  return new RunContext(options)
}
