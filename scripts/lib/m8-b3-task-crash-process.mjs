/**
 * Independent-process orchestration for the M8-B3 task-persistence crash harness.
 *
 * The harness only accepts a crash that it caused itself: the parent waits for
 * a child-published boundary marker, proves the marker names the exact child
 * PID that is still alive, sends SIGKILL from the parent process, and then
 * verifies the child actually exited with the missing SIGKILL signal. This
 * module owns those process primitives so the matrix can be exercised by
 * Vitest against short-lived real child processes instead of mocked handles.
 *
 * @module scripts/lib/m8-b3-task-crash-process
 */

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { assertCrashMarker } from './m8-b3-task-crash-protocol.mjs'

/**
 * Wait for one wall-clock interval.
 * @param ms - milliseconds to wait.
 * @returns a promise resolved after the interval.
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Report whether a PID can be signalled by this process.
 *
 * ESRCH means the process is gone; EPERM means it exists but belongs to another
 * user, which the harness treats as not alive because it cannot own the child.
 * @param pid - process id to probe.
 * @returns true when `kill(pid, 0)` succeeds.
 */
export function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Start one child process and track its output and exit facts.
 *
 * The tracked object is the only handle the harness uses: `exitInfo` stays null
 * until the child has closed, and `exited` resolves with the same record.
 *
 * @param options - spawn inputs.
 * @param options.executable - executable to run, defaults to the current node.
 * @param options.args - argument vector.
 * @param options.cwd - working directory.
 * @param options.stdio - stdio configuration, defaults to pipes with ignored stdin.
 * @returns the tracked child: pid, accumulated output, exit record and exit promise.
 */
export function spawnTrackedProcess({ executable = process.execPath, args, cwd, stdio = ['ignore', 'pipe', 'pipe'] }) {
  const child = spawn(executable, args, { cwd, stdio })
  const tracked = {
    child,
    pid: child.pid ?? null,
    output: '',
    exitInfo: null,
    exited: null,
  }
  tracked.exited = new Promise(resolveExit => {
    child.on('close', (code, signal) => {
      tracked.exitInfo = { code, signal, at: new Date().toISOString() }
      resolveExit(tracked.exitInfo)
    })
  })
  child.stdout.on('data', chunk => { tracked.output += chunk })
  child.stderr.on('data', chunk => { tracked.output += chunk })
  child.on('error', error => { tracked.output += String(error) })
  return tracked
}

/**
 * Run one child process to completion and persist its combined output.
 *
 * @param options - run inputs.
 * @param options.executable - executable to run, defaults to the current node.
 * @param options.args - argument vector.
 * @param options.cwd - working directory.
 * @param options.logPath - file that receives the combined stdout and stderr.
 * @returns the observable process facts: pid, exit code, exit signal and output.
 */
export async function runProcessToCompletion({ executable = process.execPath, args, cwd, logPath }) {
  const tracked = spawnTrackedProcess({ executable, args, cwd })
  await tracked.exited
  writeFileSync(logPath, tracked.output)
  return { pid: tracked.pid, code: tracked.exitInfo.code, signal: tracked.exitInfo.signal, output: tracked.output }
}

/**
 * Wait for the child to publish its boundary marker or to exit.
 *
 * @param options - wait inputs.
 * @param options.markerPath - marker file the child publishes atomically.
 * @param options.tracked - tracked child returned by spawnTrackedProcess.
 * @param options.timeoutMs - maximum wait, defaults to 15 seconds.
 * @param options.pollMs - polling interval, defaults to 20 ms.
 * @param options.validate - marker validator, defaults to assertCrashMarker.
 * @returns the validated marker, or null when the child exited without one.
 */
export async function waitForMarker({ markerPath, tracked, timeoutMs = 15_000, pollMs = 20, validate = assertCrashMarker }) {
  const deadline = Date.now() + timeoutMs
  let parseError = null
  while (Date.now() < deadline) {
    if (existsSync(markerPath)) {
      const text = readFileSync(markerPath, 'utf8')
      // The child creates the file before its bytes land, so an empty or
      // partially written marker is a transient observation, not a verdict.
      // A persistently unreadable marker is still reported as a harness error.
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch (error) {
        parseError = error
        await sleep(pollMs)
        continue
      }
      return validate(parsed)
    }
    if (tracked.exitInfo !== null) break
    await sleep(pollMs)
  }
  if (parseError !== null) throw parseError
  return null
}

/**
 * Wait for a child exit record, bounded by a timeout.
 *
 * @param options - wait inputs.
 * @param options.tracked - tracked child returned by spawnTrackedProcess.
 * @param options.timeoutMs - maximum wait, defaults to 5 seconds.
 * @returns the child's exit record, or `{ timeout: true }` when it did not exit.
 */
export function waitForExit({ tracked, timeoutMs = 5_000 }) {
  return Promise.race([tracked.exited, sleep(timeoutMs).then(() => ({ timeout: true }))])
}

/** Whether an exit record proves the platform terminate operation requested by the parent. */
export function exitProvesRequestedTerminate(exit) {
  if (exit === null || exit === undefined || exit.timeout === true) return false
  if (process.platform === 'win32') {
    // Windows has no POSIX signal metadata for process.kill: termination is
    // observed as a non-zero exit with signal null. Combined with the exact
    // live-marker PID and the parent's terminate request, this is the strongest
    // portable evidence Node exposes on that platform.
    return exit.signal === null && typeof exit.code === 'number' && exit.code !== 0
  }
  return exit.signal === 'SIGKILL' && exit.code === null
}

/**
 * Kill a child from the parent and prove the kill actually happened.
 *
 * The kill is only `real` when the parent requested SIGKILL for a marker-PID
 * match that was alive immediately before the signal, and the child then exited
 * with signal SIGKILL and no ordinary exit code. A child that never published a
 * marker is still terminated, but the kill record stays non-evidence.
 *
 * @param options - kill inputs.
 * @param options.tracked - tracked child returned by spawnTrackedProcess.
 * @param options.marker - verified boundary marker, or null when none arrived.
 * @param options.senderPid - pid recorded as the sender, defaults to process.pid.
 * @param options.exitTimeoutMs - maximum wait for the exit, defaults to 5 seconds.
 * @param options.kill - signal function, defaults to process.kill.
 * @returns the kill record written into the evidence.
 */
export async function killAndVerify({ tracked, marker, senderPid = process.pid, exitTimeoutMs = 5_000, kill = process.kill.bind(process) }) {
  const killRecord = {
    childPid: tracked.pid,
    senderPid,
    requestedSignal: null,
    requestedAt: null,
    markerPid: marker?.pid ?? null,
    pidMatchesMarker: marker !== null && marker.pid === tracked.pid,
    aliveBeforeKill: tracked.pid !== null && tracked.pid !== undefined && isProcessAlive(tracked.pid),
    phase: marker?.phase ?? null,
    real: false,
    exit: null,
  }
  if (marker !== null && killRecord.pidMatchesMarker && killRecord.aliveBeforeKill) {
    killRecord.requestedSignal = 'SIGKILL'
    killRecord.requestedAt = new Date().toISOString()
    kill(tracked.pid, 'SIGKILL')
  } else if (tracked.exitInfo === null) {
    kill(tracked.pid, 'SIGKILL')
  }
  const exit = await waitForExit({ tracked, timeoutMs: exitTimeoutMs })
  killRecord.exit = exit
  killRecord.real = killRecord.requestedSignal === 'SIGKILL'
    && killRecord.pidMatchesMarker
    && killRecord.aliveBeforeKill
    && exitProvesRequestedTerminate(exit)
  return killRecord
}
