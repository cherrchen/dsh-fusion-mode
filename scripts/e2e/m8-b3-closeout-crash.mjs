/**
 * M8-B-FR-Closeout real Host / Provider crash-safety lane (CO-S01-A/-B/-C).
 *
 * Each case boots the shipped Web-profile Host composition in an independent OS
 * process from the frozen FR-Closeout packed candidate, with an isolated
 * `$DSH_HOME`, its own SQLite file and a `--patch` overlay that mounts this
 * lane's Host-side plugin. The provider it contributes records every assembled
 * model request and can hold one request open, so the parent can prove a real
 * model request was in flight and unfinished when it sends the real SIGKILL.
 *
 * After the kill the parent proves the child exit status (code null, signal
 * SIGKILL), starts a second Host against the SAME home, and lets the restart
 * driver read durable SQLite rows, native Session logs and the provider capture
 * before it sends one genuinely new trusted prompt. The verdict of every check
 * is derived from those real-process facts; no mock exception, graceful shutdown
 * or coordinator-only stand-in substitutes for the kill.
 *
 * Evidence: `.work/m8-b3/fr-closeout/crash/<runId>/`, one run-report.json.
 *
 * Scenarios:
 *   S01-A - Fusion Lead receives a legal prompt; the provider holds the model
 *           request; real Host SIGKILL; restart; the old UserTask identity is
 *           preserved and unfinished, nothing is replayed, and one new trusted
 *           send starts exactly one new request.
 *   S01-B - a real Sidekick execution is in flight; the old activation is not
 *           auto-advanced, not fabricated complete, and not resumed.
 *   S01-C - two real queued user occurrences behind a held first turn are
 *           killed around the native release boundary; the queue is not rebuilt
 *           or replayed and a new trusted send can legally re-enter.
 *
 * @module scripts/e2e/m8-b3-closeout-crash
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import {
  CleanupOutcome,
  createRunContext,
  freeTcpPort,
  isPidAlive,
} from './browser.mjs'
import { installPluginProfile, resolveDshCliPath } from '../lib/dsh-runtime.mjs'
import { LIVE_MARKERS, readCapture, readDurable, readSessionFacts } from './m8-b3-closeout-crash-child.mjs'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const DSH = resolveDshCliPath()
const CHILD = join(REPO, 'scripts', 'e2e', 'm8-b3-closeout-crash-child.mjs')
const CRASH_ROOT = process.env.DSH_FUSION_CRASH_EVIDENCE === undefined || process.env.DSH_FUSION_CRASH_EVIDENCE === ''
  ? join(REPO, '.work', 'm8-b3', 'fr-closeout', 'crash')
  : process.env.DSH_FUSION_CRASH_EVIDENCE
const PACK = process.env.M8B3_FR_PACK === undefined || process.env.M8B3_FR_PACK === ''
  ? join(REPO, '.work', 'm8-b3', 'fr-closeout', 'final-candidate', 'pack-a', 'dsh-fusion-preset-0.0.0.tgz')
  : process.env.M8B3_FR_PACK
const EXPECTED_PACK_SHA = '2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6'
const PROFILE = 'm8b3-fr-closeout-crash'
const PLUGIN_NAME = 'dsh-fusion-preset'

const startedAt = new Date()
const runId = startedAt.toISOString().replace(/[:.]/g, '-')
const RUN_ROOT = join(CRASH_ROOT, runId)
const failures = []
const caseReports = []
const checks = []
let checksRun = 0

/** Print, record and accumulate one check result. */
function check(caseId, id, passed, detail = null) {
  checksRun += 1
  const ok = passed === true
  const row = { case: caseId, id, verdict: passed === null ? 'NOT RUN' : ok ? 'PASS' : 'FAIL', passed: passed === null ? null : ok, detail }
  checks.push(row)
  if (passed !== null && !ok) failures.push(row)
  console.log('[' + (passed === null ? 'NOT RUN' : ok ? 'PASS' : 'FAIL') + '] ' + caseId + ' ' + id + (detail === null ? '' : ' — ' + JSON.stringify(detail).slice(0, 1600)))
  return ok
}

/** Whether one object is a plain record. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Serialize one YAML scalar. */
function yamlInline(value) {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value === null || value === undefined) return 'null'
  return JSON.stringify(value)
}

/**
 * Serialize one YAML mapping or sequence block.
 * @param value - mapping or sequence to serialize.
 * @param indent - leading spaces of every emitted line.
 * @returns the block text without a trailing newline.
 */
function yamlBlock(value, indent) {
  const pad = ' '.repeat(indent)
  const lines = []
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isRecord(item)) {
        const entries = Object.entries(item)
        if (entries.length === 0) {
          lines.push(pad + '- {}')
          continue
        }
        lines.push(pad + '- ' + entries[0][0] + ': ' + yamlInline(entries[0][1]))
        for (const entry of entries.slice(1)) lines.push(pad + '  ' + entry[0] + ': ' + yamlInline(entry[1]))
      } else {
        lines.push(pad + '- ' + yamlInline(item))
      }
    }
    return lines.join('\n')
  }
  for (const entry of Object.entries(value)) {
    if (isRecord(entry[1])) {
      lines.push(pad + entry[0] + ':')
      lines.push(yamlBlock(entry[1], indent + 2))
    } else if (Array.isArray(entry[1])) {
      if (entry[1].length === 0) lines.push(pad + entry[0] + ': []')
      else {
        lines.push(pad + entry[0] + ':')
        lines.push(yamlBlock(entry[1], indent + 2))
      }
    } else {
      lines.push(pad + entry[0] + ': ' + yamlInline(entry[1]))
    }
  }
  return lines.join('\n')
}

/** Write one JSON evidence file. */
function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

/** Read one JSON evidence file, or null. */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** Poll one predicate until it holds. */
async function waitFor(checkFn, label, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const value = await checkFn()
      if (value === true) return
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('timed out waiting for ' + label + (lastError === null ? '' : ': ' + String(lastError instanceof Error ? lastError.message : lastError)))
}

/** Wait for one driver phase to publish either its ready/result file or its error file. */
async function waitForDriverFile(primaryPath, errorPath, timeoutMs) {
  let errorText = null
  await waitFor(() => {
    if (existsSync(errorPath)) {
      const parsed = readJson(errorPath)
      errorText = parsed === null ? 'driver error file present' : String(parsed.error)
      return true
    }
    return existsSync(primaryPath)
  }, primaryPath + ' or ' + errorPath, timeoutMs)
  if (errorText !== null) throw new Error('driver phase failed: ' + errorText.slice(0, 4000))
}

/** Run one dsh CLI command against one isolated home. */
function runDsh(args, home, timeoutMs = 240_000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [DSH, ...args], {
      cwd: REPO,
      env: childEnv(home),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk) => { output += String(chunk) })
    child.stderr.on('data', (chunk) => { output += String(chunk) })
    const timer = setTimeout(() => { child.kill('SIGKILL') }, timeoutMs)
    child.on('exit', (code) => { clearTimeout(timer); resolve({ code, output }) })
  })
}

/** The environment every isolated Host child receives. */
function childEnv(home) {
  if (process.env.DSH_FUSION_PRESET_COMPAT !== undefined && process.env.DSH_FUSION_PRESET_COMPAT !== '') {
    throw new Error('DSH_FUSION_PRESET_COMPAT is set; this lane must run without the upgrade exemption')
  }
  return { ...process.env, DSH_HOME: home }
}

/** Append one provider capture record (parent-side evidence only). */
function captureCount(records) {
  return records.filter((record) => record.parseError !== true).length
}

/** Conversation requests only: auxiliary title/summary requests are not turns. */
function conversation(records) {
  return records.filter((record) => record.parseError !== true && record.purpose === null)
}

/** Conversation records with one marker and optional phase. */
function marked(records, marker, phase = null) {
  return conversation(records).filter((record) => record.marker === marker && (phase === null || record.phase === phase))
}

/** Conversation requests that actually opened one provider request. */
function requestStarts(records) {
  return conversation(records).filter((record) => record.phase === 'request-start')
}

/** The durable post-Stop queue admission rows of one domain. */
function admissionRows(database) {
  const rows = []
  for (const row of database?.auditEvents ?? []) {
    if (row.event_type !== 'task-decision.admitted') continue
    try {
      rows.push(JSON.parse(row.payload_json))
    } catch {
      rows.push(null)
    }
  }
  return rows.filter((row) => row !== null)
}

/** Whether one capture projection has a conversation record for the marker and phase. */
function captureHas(records, marker, phase) {
  return (records ?? []).some((record) => record.parseError !== true && (record.purpose === null || record.purpose === undefined) && record.marker === marker && record.phase === phase)
}

/** Index of the first conversation record for one marker and phase, or -1. */
function captureIndex(records, marker, phase) {
  return (records ?? []).findIndex((record) => record.parseError !== true && (record.purpose === null || record.purpose === undefined) && record.marker === marker && record.phase === phase)
}

/** The conversation records of one capture projection (auxiliary requests removed). */
function conversationSummary(records) {
  return (records ?? []).filter((record) => record.parseError !== true && (record.purpose === null || record.purpose === undefined))
}

/** The one collaboration row of one durable database dump, or null. */
function domainRow(database) {
  const rows = database?.collaborations ?? []
  return rows.length === 1 ? rows[0] : null
}

/** Whether any durable user task reached a terminal accepted/completed state. */
function acceptedUserTasks(database) {
  return (database?.userTasks ?? []).filter((row) => row.status === 'accepted' || row.status === 'completed')
}

/** Whether any durable batch reached accepted. */
function acceptedBatches(database) {
  return (database?.batches ?? []).filter((row) => row.status === 'accepted')
}

/** Effects confirmed without a native receipt, which must never happen. */
function confirmedWithoutReceipt(database) {
  return (database?.effects ?? []).filter((row) => row.state === 'confirmed' && (row.native_receipt === null || row.native_receipt === undefined))
}

/** One compact durable summary used in check details. */
function durableSummary(database) {
  if (database === null || database === undefined) return null
  return {
    collaborations: (database.collaborations ?? []).map((row) => ({ lead: row.lead_session_id, epoch: row.epoch, phase: row.phase, owner: row.owner_session_id, stop: row.stop_requested, version: row.state_version })),
    userTasks: (database.userTasks ?? []).map((row) => ({ id: row.user_task_id, status: row.status })),
    batches: (database.batches ?? []).map((row) => ({ id: row.batch_id, status: row.status, sidekick: row.sidekick_session_id })),
    activations: (database.activations ?? []).map((row) => ({ id: row.activation_id, state: row.state, native: row.native_session_id, epoch: row.epoch })),
    handoffs: (database.handoffs ?? []).map((row) => ({ id: row.handoff_id, kind: row.kind, phase: row.phase, activation: row.activation_id })),
    effects: (database.effects ?? []).map((row) => ({ id: row.effect_id, type: row.effect_type, state: row.state, receipt: row.native_receipt })),
    acceptances: (database.acceptances ?? []).length,
    recoveryCases: (database.recoveryCases ?? []).map((row) => ({ id: row.case_id, state: row.state })),
  }
}

/** SQLite integrity of one database file. */
function sqliteCheck(databasePath) {
  if (!existsSync(databasePath)) return { available: false, reason: 'missing' }
  try {
    const database = new DatabaseSync(databasePath, { readOnly: true })
    try {
      database.exec('PRAGMA busy_timeout = 5000')
      const result = database.prepare('PRAGMA quick_check').get()
      return { available: true, ok: result.quick_check === 'ok', detail: result }
    } finally {
      database.close()
    }
  } catch (error) {
    return { available: false, reason: String(error instanceof Error ? error.message : error) }
  }
}

/** Copy one SQLite database with its WAL/SHM companions into evidence. */
function copyDatabaseEvidence(directory, databasePath, name) {
  const copied = []
  for (const suffix of ['', '-wal', '-shm']) {
    const source = databasePath + suffix
    if (!existsSync(source)) continue
    const target = join(directory, name + suffix)
    copyFileSync(source, target)
    copied.push(target)
  }
  return copied
}

/** Read one native Session log projection for evidence and assertions. */
function sessionEvidence(home, sessionId) {
  const facts = readSessionFacts(home, sessionId)
  return facts
}

/** Turn-by-turn projection of one persisted native Session log. */
function analyzeTurns(log) {
  const turns = []
  let current = null
  for (const event of log?.events ?? []) {
    if (event.type === 'turn/start') {
      current = { startSeq: event.seq, endSeq: null, endReason: null, assistant: [], userMarkers: [], userMessages: [] }
      turns.push(current)
      continue
    }
    if (current === null) continue
    if (event.type === 'turn/end') {
      current.endSeq = event.seq
      current.endReason = event.reason
      continue
    }
    if (event.type === 'assistant/message') current.assistant.push((event.text ?? '').slice(0, 300))
    if (event.type === 'user/message' && event.sourceKind === 'user') {
      current.userMessages.push((event.text ?? '').slice(0, 400))
      current.userMarkers.push(event.text ?? '')
    }
  }
  return turns
}

/** Event type counts of one Session log projection. */
function eventCounts(log) {
  const counts = {}
  for (const event of log?.events ?? []) counts[event.type] = (counts[event.type] ?? 0) + 1
  return counts
}

/** Whether any recorded user message of one log contains a marker. */
function logHasUserMarker(log, marker) {
  return (log?.events ?? []).some((event) => event.type === 'user/message' && event.sourceKind === 'user' && typeof event.text === 'string' && event.text.includes(marker))
}

/** The marker texts of the lane. Each one is a stable substring of a prompt. */
const MARKERS = {
  A: {
    primary: 'M8B3-CRA-A-USER',
    next: 'M8B3-CRA-A-NEW',
  },
  B: {
    primary: 'M8B3-CRB-B-USER',
    delegate: 'M8B3-CRB-B-DELEGATE',
    next: 'M8B3-CRB-B-NEW',
  },
  C: {
    first: 'M8B3-CRC-C1-USER',
    second: 'M8B3-CRC-C2-USER',
    third: 'M8B3-CRC-C3-USER',
    next: 'M8B3-CRC-C4-NEW',
  },
}

/**
 * S01-A: Fusion Lead model request held open, real SIGKILL, restart, exactly one
 * new trusted send.
 */
function s01aChecks(facts) {
  const id = 'S01-A'
  const m = MARKERS.A
  const kill = facts.kill ?? {}
  const phase1 = facts.phase1 ?? {}
  const phase2 = facts.phase2 ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host1?.pid) && facts.host1.pid > 0 && facts.host1.pid === phase1.created?.hostPid && phase1.created?.hostPid === phase1.ready?.hostPid, { spawned: facts.host1?.pid ?? null, childCreated: phase1.created?.hostPid ?? null, childReady: phase1.ready?.hostPid ?? null })
  check(id, 'host.alive-before-kill', kill.aliveBefore === true, { pid: kill.pid ?? null })
  check(id, 'kill.sigkill-observed', kill.exit?.signal === 'SIGKILL' && kill.exit?.code === null && kill.exit?.timeout !== true, kill.exit ?? null)
  const preKillStarts = requestStarts(facts.preKillCapture ?? [])
  const starts = marked(facts.preKillCapture ?? [], m.primary, 'request-start')
  const held = marked(facts.preKillCapture ?? [], m.primary, 'held')
  const completes = marked(facts.preKillCapture ?? [], m.primary, 'request-complete')
  check(id, 'provider.request-in-flight-unfinished', starts.length === 1 && held.length === 1 && completes.length === 0 && starts[0]?.sessionId === phase1.created?.sessionId, { starts: starts.length, held: held.length, completes: completes.length, sessionId: starts[0]?.sessionId ?? null, lead: phase1.created?.sessionId ?? null })
  check(id, 'provider.only-one-conversation-request-before-kill', preKillStarts.length === 1 && preKillStarts[0].marker === m.primary, { starts: preKillStarts.map((record) => record.marker), purposes: (facts.preKillCapture ?? []).map((record) => record.purpose) })
  const crashed = facts.dbCrashed ?? {}
  const crashedDomain = domainRow(crashed)
  check(id, 'durable.domain-exists', crashedDomain !== null && crashedDomain.lead_session_id === phase1.created?.sessionId, durableSummary(crashed)?.collaborations ?? null)
  check(id, 'durable.user-task-open-not-accepted', (crashed.userTasks ?? []).length === 1 && acceptedUserTasks(crashed).length === 0 && ['active', 'open'].includes(String(crashed.userTasks?.[0]?.status)), durableSummary(crashed)?.userTasks ?? null)
  check(id, 'durable.no-fabricated-acceptance', acceptedBatches(crashed).length === 0 && (crashed.acceptances ?? []).length === 0 && (crashed.handoffs ?? []).length === 0, durableSummary(crashed))
  check(id, 'durable.no-effect-in-flight', (crashed.effects ?? []).length === 0 && confirmedWithoutReceipt(crashed).length === 0, durableSummary(crashed)?.effects ?? null)
  const ready = phase2.ready ?? {}
  const recovered = ready.durable ?? {}
  const recoveredDomain = domainRow(recovered)
  check(id, 'recovery.clean-no-unknown-effects', ready.recovery !== null && ready.recovery !== undefined && ready.recovery.unknownEffects === 0 && ready.recovery.uncertain === 0, ready.recovery ?? null)
  check(id, 'recovery.user-task-identity-preserved', (recovered.userTasks ?? []).length === 1 && (recovered.userTasks ?? [])[0]?.user_task_id === crashed.userTasks?.[0]?.user_task_id && acceptedUserTasks(recovered).length === 0, { crashed: durableSummary(crashed)?.userTasks ?? null, recovered: durableSummary(recovered)?.userTasks ?? null })
  check(id, 'recovery.epoch-conservatively-consistent', recoveredDomain !== null && crashedDomain !== null && String(recoveredDomain.epoch) === String(crashedDomain.epoch) && String(recoveredDomain.lead_session_id) === String(crashedDomain.lead_session_id) && Number(recoveredDomain.stop_requested) === 0 && recoveredDomain.phase !== 'completed', { crashed: durableSummary(crashed)?.collaborations ?? null, recovered: durableSummary(recovered)?.collaborations ?? null })
  const crashLog = facts.crashLog ?? { events: [] }
  const crashTurns = analyzeTurns(crashLog)
  const crashTypes = eventCounts(crashLog)
  check(id, 'native-log.crashed-turn-open', crashTurns.length === 1 && crashTurns[0].endSeq === null && crashTypes['assistant/message'] === undefined && logHasUserMarker(crashLog, m.primary), { turns: crashTurns, types: crashTypes })
  const preSendLog = ready.sessionLog ?? { events: [] }
  const preSendTypes = eventCounts(preSendLog)
  const killRecordCount = captureCount(facts.preKillCapture ?? [])
  const preSendRecords = facts.restartedCaptureBeforeSend ?? []
  const replayRecords = preSendRecords.slice(killRecordCount)
  check(id, 'restart.no-provider-request-before-new-send', preSendRecords.length === killRecordCount && replayRecords.length === 0 && ready.captureCount === killRecordCount, { killCount: killRecordCount, restartReadyCount: ready.captureCount ?? null, beforeSendCount: preSendRecords.length, replay: replayRecords.length })
  check(id, 'restart.no-native-turn-replayed', (preSendTypes['turn/start'] ?? 0) === (crashTypes['turn/start'] ?? 0) && (preSendTypes['assistant/message'] ?? 0) === 0 && (preSendTypes['user/message'] ?? 0) === (crashTypes['user/message'] ?? 0), { crashed: crashTypes, preSend: preSendTypes })
  const result = phase2.result ?? {}
  const postCapture = facts.captureAfter ?? []
  const postOnly = postCapture.slice(killRecordCount)
  const nextStarts = marked(postCapture, m.next, 'request-start')
  const nextCompletes = marked(postCapture, m.next, 'request-complete')
  const oldAfterRestart = conversation(postOnly).filter((record) => record.marker === m.primary)
  check(id, 'new-send.accepted', result.accepted === true && result.hostPid === facts.host2?.pid, { accepted: result.accepted ?? null, hostPid: result.hostPid ?? null, restartPid: facts.host2?.pid ?? null })
  check(id, 'new-send.exactly-one-new-request', nextStarts.length === 1 && nextCompletes.length === 1 && oldAfterRestart.length === 0 && requestStarts(postCapture).length === 2, { starts: requestStarts(postCapture).map((record) => ({ marker: record.marker, phase: record.phase })), afterKillConversation: conversation(postOnly).map((record) => ({ marker: record.marker, phase: record.phase })) })
  const postLog = facts.finalLog ?? result.sessionLog ?? { events: [] }
  const postTurns = analyzeTurns(postLog)
  const newTurn = postTurns.find((turn) => turn.userMarkers.some((text) => text.includes(m.next)))
  check(id, 'new-send.single-turn-completed-with-response', result.waitOutcome?.reason === 'idle' && newTurn !== undefined && newTurn.endReason?.kind === 'completed' && newTurn.assistant.length >= 1, { waitReason: result.waitOutcome?.reason ?? null, waitError: result.waitOutcome?.error ?? null, newTurn: newTurn ?? null })
  check(id, 'native-log.crashed-turn-never-completed', postTurns.every((turn) => !turn.userMarkers.some((text) => text.includes(m.primary)) || turn.endReason?.kind !== 'completed'), { turns: postTurns.map((turn) => ({ end: turn.endReason, user: turn.userMarkers.map((text) => text.slice(0, 80)) })) })
  const crashedTurn = postTurns.find((turn) => turn.userMarkers.some((text) => text.includes(m.primary)))
  check(id, 'native-log.crashed-turn-closed-as-interrupted', crashedTurn !== undefined && crashedTurn.endReason?.kind === 'interrupted' && (crashedTurn.assistant ?? []).length === 0, { crashedTurn: crashedTurn ?? null })
  const finalDb = facts.dbFinal ?? {}
  check(id, 'final.user-task-still-not-accepted', (finalDb.userTasks ?? []).length === 1 && (finalDb.userTasks ?? [])[0]?.user_task_id === crashed.userTasks?.[0]?.user_task_id && acceptedUserTasks(finalDb).length === 0 && acceptedBatches(finalDb).length === 0 && (finalDb.acceptances ?? []).length === 0, durableSummary(finalDb)?.userTasks ?? null)
  const finalDomain = domainRow(finalDb)
  check(id, 'final.epoch-still-conservative', finalDomain !== null && crashedDomain !== null && String(finalDomain.epoch) === String(crashedDomain.epoch) && confirmedWithoutReceipt(finalDb).length === 0, { crashed: durableSummary(crashed)?.collaborations ?? null, final: durableSummary(finalDb)?.collaborations ?? null })
  check(id, 'cleanup.crash-verified-up-and-port-released', facts.cleanup?.crash?.outcome === CleanupOutcome.VERIFIED_CLEAN && facts.cleanup?.crash?.processExited === true, facts.cleanup?.crash ?? null)
  check(id, 'cleanup.restart-verified', facts.cleanup?.restart?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.restart ?? null)
}

/**
 * S01-B: a real Sidekick execution is in flight when the Host dies; the old
 * activation must not auto-advance or be fabricated complete after restart.
 */
function s01bChecks(facts) {
  const id = 'S01-B'
  const m = MARKERS.B
  const kill = facts.kill ?? {}
  const phase1 = facts.phase1 ?? {}
  const phase2 = facts.phase2 ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host1?.pid) && facts.host1.pid === phase1.created?.hostPid && phase1.created?.hostPid === phase1.ready?.hostPid, { spawned: facts.host1?.pid ?? null, child: phase1.ready?.hostPid ?? null })
  check(id, 'kill.sigkill-observed', kill.exit?.signal === 'SIGKILL' && kill.exit?.code === null && kill.aliveBefore === true, kill.exit ?? null)
  const sidekickHeld = marked(facts.preKillCapture ?? [], m.delegate, 'held')
  const leadDelegate = marked(facts.preKillCapture ?? [], m.primary, 'request-complete')
  check(id, 'provider.sidekick-in-flight-at-kill', sidekickHeld.length === 1 && leadDelegate.length === 1 && String(sidekickHeld[0]?.sessionId ?? '').startsWith('fusion-sidekick-'), { held: sidekickHeld.map((record) => ({ sessionId: record.sessionId, marker: record.marker })), leadDelegation: leadDelegate.map((record) => record.marker) })
  const crashed = facts.dbCrashed ?? {}
  const crashedDomain = domainRow(crashed)
  const activation = (crashed.activations ?? [])[0] ?? null
  const batch = (crashed.batches ?? [])[0] ?? null
  check(id, 'durable.delegation-recorded', activation !== null && batch !== null && activation.state === 'started' && batch.status !== 'accepted' && crashedDomain !== null && Number(crashedDomain.stop_requested) === 0, durableSummary(crashed))
  check(id, 'durable.no-fabricated-completion-before-crash', acceptedBatches(crashed).length === 0 && (crashed.acceptances ?? []).length === 0 && (crashed.handoffs ?? []).every((row) => row.kind !== 'complete'), durableSummary(crashed))
  const ready = phase2.ready ?? {}
  const recovered = ready.durable ?? {}
  const recovery = ready.recovery ?? null
  const recoveredActivation = (recovered.activations ?? [])[0] ?? null
  const recoveredDomain = domainRow(recovered)
  check(id, 'recovery.activation-frozen-uncertain', recoveredActivation !== null && recoveredActivation.state === 'uncertain', { crashed: activation === null ? null : { state: activation.state }, recovered: recoveredActivation === null ? null : { state: recoveredActivation.state } })
  check(id, 'recovery.domain-uncertain-not-revived', recoveredDomain !== null && recoveredDomain.phase === 'uncertain' && recoveredDomain.convergence === 'uncertain' && Number(recoveredDomain.stop_requested) === 0, { domain: durableSummary(recovered)?.collaborations ?? null, report: recovery })
  check(id, 'recovery.unknown-activation-reported', recovery !== null && recovery.uncertain >= 1 && (recovered.recoveryCases ?? []).length >= 1, { report: recovery, cases: durableSummary(recovered)?.recoveryCases ?? null })
  const sidekickLog = facts.sidekickCrashLog ?? { events: [] }
  const sidekickTypes = eventCounts(sidekickLog)
  check(id, 'native-log.sidekick-turn-open-no-fabricated-response', sidekickTypes['turn/start'] >= 1 && (sidekickTypes['turn/end'] ?? 0) === 0 && (sidekickTypes['assistant/message'] ?? 0) === 0, { types: sidekickTypes })
  const preSend = facts.restartedCaptureBeforeSend ?? []
  const killRecordCount = captureCount(facts.preKillCapture ?? [])
  const preSendAfterKill = preSend.slice(killRecordCount)
  const sidekickAfterKill = conversation(preSendAfterKill).filter((record) => record.marker === m.delegate)
  check(id, 'restart.no-auto-advance-before-new-send', preSend.length === killRecordCount && preSendAfterKill.length === 0 && sidekickAfterKill.length === 0 && ready.captureCount === killRecordCount, { killCount: killRecordCount, restartCount: ready.captureCount ?? null, afterKill: preSendAfterKill.length, sidekickRequests: sidekickAfterKill.length })
  check(id, 'restart.no-sidekick-resume', (facts.sidekickRestartLog?.events ?? []).length === (sidekickLog.events ?? []).length, { before: sidekickTypes, after: eventCounts(facts.sidekickRestartLog) })
  const result = phase2.result ?? {}
  const postCapture = facts.captureAfter ?? []
  const postOnly = postCapture.slice(captureCount(facts.preKillCapture ?? []))
  const nextStarts = marked(postCapture, m.next, 'request-start')
  const nextCompletes = marked(postCapture, m.next, 'request-complete')
  const sidekickAfterRestart = conversation(postOnly).filter((record) => record.marker === m.delegate)
  check(id, 'new-send.accepted-exactly-one-request', result.accepted === true && result.hostPid === facts.host2?.pid && nextStarts.length === 1 && nextCompletes.length === 1 && sidekickAfterRestart.length === 0, { accepted: result.accepted ?? null, next: nextStarts.length, sidekickRequestsAfter: sidekickAfterRestart.length })
  const finalDb = facts.dbFinal ?? {}
  const finalDomain = domainRow(finalDb)
  const finalActivation = (finalDb.activations ?? [])[0] ?? null
  check(id, 'final.no-fabricated-sidekick-completion', acceptedBatches(finalDb).length === 0 && (finalDb.acceptances ?? []).length === 0 && (finalDb.handoffs ?? []).every((row) => row.kind !== 'complete') && finalActivation !== null && finalActivation.state === 'uncertain', { durable: durableSummary(finalDb), handoffs: (finalDb.handoffs ?? []).map((row) => ({ kind: row.kind, phase: row.phase })) })
  const finalSidekickTypes = eventCounts(facts.finalSidekickLog)
  check(id, 'final.sidekick-turn-still-open-and-unanswered', finalSidekickTypes['turn/start'] >= 1 && (finalSidekickTypes['turn/end'] ?? 0) === 0 && (finalSidekickTypes['assistant/message'] ?? 0) === 0 && facts.finalSidekickLog?.events?.length === sidekickLog.events?.length, { crash: sidekickTypes, final: finalSidekickTypes })
  // A recovery withdrawal legitimately bumps the epoch and clears the owner; what
  // must never happen is a revived generation, a second activation or a
  // fabricated completion.
  check(id, 'final.domain-not-revived', finalDomain !== null && finalDomain.phase === 'uncertain' && finalDomain.owner_session_id === null && Number(finalDomain.stop_requested) === 0 && finalDomain.stop_reason === null && Number(finalDomain.epoch) >= Number(crashedDomain?.epoch) && (finalDb.activations ?? []).length === (crashed.activations ?? []).length && confirmedWithoutReceipt(finalDb).length === 0, { crashed: durableSummary(crashed)?.collaborations ?? null, final: durableSummary(finalDb)?.collaborations ?? null, activations: durableSummary(finalDb)?.activations ?? null })
  check(id, 'final.recovery-case-open-for-user', (finalDb.recoveryCases ?? []).length === 1 && finalDb.recoveryCases[0].state !== 'confirmed', { cases: durableSummary(finalDb)?.recoveryCases ?? null })
  check(id, 'cleanup.crash-verified', facts.cleanup?.crash?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.crash ?? null)
  check(id, 'cleanup.restart-verified', facts.cleanup?.restart?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.restart ?? null)
}

/**
 * S01-C: two real queued user occurrences behind a held turn, killed around the
 * native release boundary; no unauthorized automatic request and no rebuild.
 */
function s01cChecks(facts) {
  const id = 'S01-C'
  const m = MARKERS.C
  const kill = facts.kill ?? {}
  const phase1 = facts.phase1 ?? {}
  const phase2 = facts.phase2 ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host1?.pid) && facts.host1.pid === phase1.created?.hostPid && phase1.created?.hostPid === phase1.ready?.hostPid, { spawned: facts.host1?.pid ?? null, child: phase1.ready?.hostPid ?? null })
  check(id, 'kill.sigkill-observed', kill.exit?.signal === 'SIGKILL' && kill.exit?.code === null && kill.aliveBefore === true, kill.exit ?? null)
  const firstHeld = marked(facts.preKillCapture ?? [], m.first, 'held')
  const secondHeld = marked(facts.preKillCapture ?? [], m.second, 'held')
  const firstComplete = marked(facts.preKillCapture ?? [], m.first, 'request-complete')
  const queued = phase1.ready?.queuedState?.queue ?? []
  const queuedTexts = queued.map((item) => (item.content ?? []).map((block) => block.text ?? '').join(' '))
  check(id, 'native.held-queue-had-two-occurrences', queued.length >= 2 && queuedTexts.some((text) => text.includes(m.second)) && queuedTexts.some((text) => text.includes(m.third)) && queued.every((item) => typeof item.rpcId === 'string' && item.rpcId.length > 0), { queue: queued, queuedState: phase1.ready?.queuedState ?? null })
  check(id, 'native.release-boundary-crossed-before-kill', firstHeld.length === 1 && firstComplete.length === 1 && secondHeld.length === 1, { firstHeld: firstHeld.length, firstComplete: firstComplete.length, secondHeld: secondHeld.length })
  const crashed = facts.dbCrashed ?? {}
  check(id, 'durable.no-fabricated-acceptance-at-crash', acceptedUserTasks(crashed).length === 0 && acceptedBatches(crashed).length === 0 && (crashed.acceptances ?? []).length === 0, durableSummary(crashed))
  const ready = phase2.ready ?? {}
  const recovered = ready.durable ?? {}
  check(id, 'recovery.clean-or-conservative', ready.recovery !== null && ready.recovery !== undefined && confirmedWithoutReceipt(recovered).length === 0, ready.recovery ?? null)
  const preSend = facts.restartedCaptureBeforeSend ?? []
  const killRecordCount = captureCount(facts.preKillCapture ?? [])
  const preSendAfterKill = preSend.slice(killRecordCount)
  const preKillSecondCount = marked(facts.preKillCapture ?? [], m.second).length
  check(id, 'restart.no-unauthorized-request-before-send', preSend.length === killRecordCount && preSendAfterKill.length === 0 && marked(preSend, m.second).length === preKillSecondCount && marked(preSend, m.third).length === 0 && ready.captureCount === killRecordCount, { killCount: killRecordCount, restartCount: ready.captureCount ?? null, afterKill: preSendAfterKill.length, second: marked(preSend, m.second).length, secondBeforeKill: preKillSecondCount, third: marked(preSend, m.third).length })
  check(id, 'restart.queue-not-rebuilt', (ready.state?.queue ?? []).length === 0 || (ready.state?.queue ?? []).every((item) => JSON.stringify(item).includes('M8B3-CRC') === false), { state: ready.state ?? null })
  const result = phase2.result ?? {}
  const postCapture = facts.captureAfter ?? []
  const postOnly = postCapture.slice(killRecordCount)
  const afterSend = postCapture.slice(result.captureAtSendCount ?? killRecordCount)
  const nextStarts = marked(postCapture, m.next, 'request-start')
  const nextCompletes = marked(postCapture, m.next, 'request-complete')
  const thirdAfter = conversation(postOnly).filter((record) => record.marker === m.third)
  const secondAfter = conversation(postOnly).filter((record) => record.marker === m.second)
  const thirdStarts = thirdAfter.filter((record) => record.phase === 'request-start')
  const thirdAfterSend = conversation(afterSend).filter((record) => record.marker === m.third)
  check(id, 'new-send.accepted-and-started', result.accepted === true && nextStarts.length === 1 && nextCompletes.length === 1, { accepted: result.accepted ?? null, next: nextStarts.length, completes: nextCompletes.length })
  check(id, 'new-send.no-old-generation-replay', secondAfter.length === 0 && thirdStarts.length <= 1, { second: secondAfter.map((record) => record.phase), third: thirdAfter.map((record) => record.phase) })
  check(id, 'new-send.only-legal-new-traffic', conversation(postOnly).every((record) => record.marker === m.next || record.marker === m.third), { afterKillConversation: conversation(postOnly).map((record) => ({ marker: record.marker, phase: record.phase })) })
  // DEC-B3-14: a surviving native queue occurrence is legal, but it must be
  // claimed only after the new trusted send; a lost queue is legal too and is
  // never rebuilt. Both outcomes are reported, never assumed.
  const queueSurvived = thirdStarts.length === 1
  check(id, 'native.queue-survived-is-not-auto-authorized', queueSurvived ? thirdAfterSend.length === thirdAfter.length : thirdAfter.length === 0, { survived: queueSurvived, thirdAfter: thirdAfter.map((record) => record.phase), thirdAfterSend: thirdAfterSend.map((record) => record.phase), captureAtSend: result.captureAtSendCount ?? null })
  const crashTurns = analyzeTurns(facts.crashLog)
  const crashOpen = crashTurns.filter((turn) => turn.endSeq === null)
  check(id, 'native-log.crashed-turn-open-no-fabricated-response', crashTurns.length === 2 && crashTurns[0].endReason?.kind === 'completed' && crashTurns[0].assistant.length === 1 && crashOpen.length === 1 && crashOpen[0].userMarkers.some((text) => text.includes(m.second)) && crashOpen[0].assistant.length === 0, { turns: crashTurns })
  const finalTurns = analyzeTurns(facts.finalLog)
  const closedOldTurn = finalTurns.find((turn) => turn.userMarkers.some((text) => text.includes(m.second)))
  const survivingTurn = finalTurns.find((turn) => turn.userMarkers.some((text) => text.includes(m.third)))
  check(id, 'native-log.old-inflight-turn-closed-interrupted', closedOldTurn !== undefined && closedOldTurn.endReason?.kind === 'interrupted' && closedOldTurn.assistant.length === 0 && (survivingTurn === undefined || (survivingTurn.endReason?.kind === 'completed' && survivingTurn.assistant.length === 1)), { closedOldTurn: closedOldTurn ?? null, survivingTurn: survivingTurn ?? null })
  const postLog = facts.finalLog ?? result.sessionLog ?? { events: [] }
  const postTurns = analyzeTurns(postLog)
  const newTurn = postTurns.find((turn) => turn.userMarkers.some((text) => text.includes(m.next)))
  check(id, 'native-log.new-turn-completed', newTurn !== undefined && newTurn.endReason?.kind === 'completed' && newTurn.assistant.length >= 1, { newTurn: newTurn ?? null, wait: result.waitOutcome ?? null })
  const finalDb = facts.dbFinal ?? {}
  check(id, 'final.no-fabricated-acceptance', acceptedUserTasks(finalDb).length === 0 && acceptedBatches(finalDb).length === 0 && (finalDb.acceptances ?? []).length === 0, durableSummary(finalDb))
  check(id, 'cleanup.crash-verified', facts.cleanup?.crash?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.crash ?? null)
  check(id, 'cleanup.restart-verified', facts.cleanup?.restart?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.restart ?? null)
}

/** Whether the durable user task is still open (never accepted/completed). */
function userTaskOpen(database) {
  const tasks = database?.userTasks ?? []
  return tasks.length >= 1 && tasks.every((row) => row.status === 'active' || row.status === 'open')
}

/** S02: Stop / claim / admission ordering with deterministic barriers. */
function s02Checks(facts) {
  const id = 'S02'
  const m = LIVE_MARKERS.S02
  const live = facts.live ?? {}
  const stopPhase = live.stopBeforeClaim ?? {}
  const claimPhase = live.claimBeforeStop ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host?.pid) && live.hostPid === facts.host?.pid, { spawned: facts.host?.pid ?? null, child: live.hostPid ?? null })
  check(id, 'stop-before-claim.trusted-native-command', stopPhase.stop?.result?.kind === 'success' && typeof stopPhase.stop?.commandId === 'string' && stopPhase.stop.result.text.includes('stopped'), stopPhase.stop ?? null)
  check(id, 'stop-before-claim.durable-latch', Number(domainRow(stopPhase.durable)?.stop_requested) === 1 && Number(domainRow(stopPhase.durable)?.epoch) >= 2, { domain: durableSummary(stopPhase.durable)?.collaborations ?? null })
  check(id, 'stop-before-claim.queue-held-at-stop', (stopPhase.queuedState?.queue ?? []).length >= 2, { queue: stopPhase.queuedState?.queue ?? null })
  check(id, 'stop-before-claim.no-request-for-queued', !captureHas(stopPhase.afterStopCapture, m.queue1, 'request-start') && !captureHas(stopPhase.afterStopCapture, m.queue2, 'request-start') && (stopPhase.heldQueueState?.queue ?? []).length >= 2, { before: stopPhase.beforeStopCount ?? null, after: stopPhase.afterStopCount ?? null, heldQueue: stopPhase.heldQueueState?.queue ?? null })
  check(id, 'stop-before-claim.held-request-aborted', captureHas(stopPhase.afterStopCapture, m.primary1, 'request-aborted'), { capture: stopPhase.afterStopCapture ?? null })
  check(id, 'stop-before-claim.no-admission-before-new-send', admissionRows(stopPhase.durable).length === 0, { admissions: admissionRows(stopPhase.durable).length })
  const admitted = stopPhase.admission ?? []
  check(id, 'stop-before-claim.single-admission-covers-queue', admitted.length === 1 && Array.isArray(admitted[0]?.nativeMessageIds) && admitted[0].nativeMessageIds.length === 3, { admitted })
  check(id, 'stop-before-claim.admission-before-queued-requests', !captureHas(stopPhase.afterAdmissionCapture, m.queue1, 'request-start') && !captureHas(stopPhase.afterAdmissionCapture, m.queue2, 'request-start'), { capture: stopPhase.afterAdmissionCapture ?? null })
  const drain = conversationSummary(stopPhase.afterDrain?.capture)
  const q1Index = captureIndex(drain, m.queue1, 'request-start')
  const q2Index = captureIndex(drain, m.queue2, 'request-start')
  check(id, 'stop-before-claim.queued-executed-once-in-fifo', q1Index >= 0 && q2Index > q1Index && drain.filter((record) => record.marker === m.queue1 && record.phase === 'request-start').length === 1 && drain.filter((record) => record.marker === m.queue2 && record.phase === 'request-start').length === 1, { q1Index, q2Index, drain })
  check(id, 'stop-before-claim.new-generation-active', Number(domainRow(stopPhase.afterDrain?.durable)?.stop_requested) === 0 && userTaskOpen(stopPhase.afterDrain?.durable) && acceptedUserTasks(stopPhase.afterDrain?.durable).length === 0 && (stopPhase.afterDrain?.durable?.acceptances ?? []).length === 0, { domain: durableSummary(stopPhase.afterDrain?.durable)?.collaborations ?? null, tasks: durableSummary(stopPhase.afterDrain?.durable)?.userTasks ?? null })
  check(id, 'claim-before-stop.queued-claimed-before-stop', captureHas(claimPhase.afterStopCapture, m.queue3, 'request-start') && captureHas(claimPhase.afterStopCapture, m.queue3, 'held'), { capture: claimPhase.afterStopCapture ?? null })
  check(id, 'claim-before-stop.inflight-never-completed', !captureHas(facts.captureAfter, m.queue3, 'request-complete'), { capture: conversation(facts.captureAfter ?? []).map((record) => ({ marker: record.marker, phase: record.phase })) })
  check(id, 'claim-before-stop.aborted-at-stop', captureHas(claimPhase.afterStopCapture, m.queue3, 'request-aborted'), { capture: claimPhase.afterStopCapture ?? null })
  check(id, 'claim-before-stop.durable-second-stop', Number(domainRow(claimPhase.durable)?.stop_requested) === 1 && Number(domainRow(claimPhase.durable)?.epoch) >= 3, { domain: durableSummary(claimPhase.durable)?.collaborations ?? null })
  const claimAfterStop = conversationSummary(claimPhase.afterStopCapture)
  check(id, 'claim-before-stop.no-new-claim-after-stop', claimAfterStop.filter((record) => record.marker === m.queue3 && record.phase === 'request-start').length === 1, { queue3: claimAfterStop.filter((record) => record.marker === m.queue3) })
  const admitted2 = claimPhase.admission ?? []
  check(id, 'claim-before-stop.second-admission-single', admitted2.length === 2 && Array.isArray(admitted2[1]?.nativeMessageIds) && admitted2[1].nativeMessageIds.length === 1, { admitted2 })
  const finalConversation = conversation(facts.captureAfter ?? [])
  check(id, 'claim-before-stop.withdrawn-claim-not-replayed', finalConversation.filter((record) => record.marker === m.queue3 && record.phase === 'request-start').length === 1, { queue3: finalConversation.filter((record) => record.marker === m.queue3) })
  check(id, 'claim-before-stop.new-send-completed', captureHas(facts.captureAfter, m.next2, 'request-complete'), { capture: finalConversation.map((record) => ({ marker: record.marker, phase: record.phase })) })
  check(id, 'claim-before-stop.no-fabricated-acceptance', acceptedUserTasks(facts.dbFinal).length === 0 && acceptedBatches(facts.dbFinal).length === 0 && (facts.dbFinal?.acceptances ?? []).length === 0 && userTaskOpen(facts.dbFinal), durableSummary(facts.dbFinal)?.userTasks ?? null)
  check(id, 'cleanup.host-verified', facts.cleanup?.host?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.host ?? null)
}

/** S03: late Sidekick completion released only after a trusted Stop. */
function s03Checks(facts) {
  const id = 'S03'
  const m = LIVE_MARKERS.S03
  const live = facts.live ?? {}
  const afterDrain = live.afterDrain ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host?.pid) && live.hostPid === facts.host?.pid, { spawned: facts.host?.pid ?? null, child: live.hostPid ?? null })
  check(id, 'trusted-stop-accepted', live.stop?.result?.kind === 'success' && live.stop.result.text.includes('stopped'), live.stop ?? null)
  check(id, 'durable-stop-latch', Number(domainRow(live.durableAfterStop)?.stop_requested) === 1, { domain: durableSummary(live.durableAfterStop)?.collaborations ?? null })
  check(id, 'sidekick-generation-withdrawn-before-release', (live.durableAfterStop?.activations ?? []).every((row) => row.state !== 'started' && row.state !== 'prepared' && row.state !== 'delivered'), { activations: durableSummary(live.durableAfterStop)?.activations ?? null })
  const classification = live.lateCompletion?.classification ?? null
  const dispatched = live.lateCompletion?.dispatchObserved === true
  check(id, 'late-completion.reachability-recorded', classification === 'stream-completed' || classification === 'stream-closed', { classification, dispatchObserved: dispatched, capture: live.lateCompletion?.captureAfterRelease ?? null })
  check(id, 'late-completion.dispatch-outcome-recorded', classification !== 'stream-completed' || typeof live.lateCompletion?.dispatchObserved === 'boolean', { classification, dispatched })
  const released = live.durableAfterRelease ?? {}
  check(id, 'late-completion.no-fabricated-completion', (released.handoffs ?? []).every((row) => row.kind !== 'complete') && acceptedBatches(released).length === 0 && (released.acceptances ?? []).length === 0, { handoffs: (released.handoffs ?? []).map((row) => ({ kind: row.kind, phase: row.phase })), batches: durableSummary(released)?.batches ?? null })
  check(id, 'late-completion.activation-withdrawn', (released.activations ?? []).length >= 1 && (released.activations ?? []).every((row) => row.state !== 'started' && row.state !== 'delivered' && row.state !== 'prepared'), { activations: durableSummary(released)?.activations ?? null })
  check(id, 'new-send.admitted-once', (live.admission ?? []).length === 1, { admission: live.admission ?? null })
  check(id, 'new-send.legal-request-completed', captureHas(afterDrain.capture, m.next, 'request-complete'), { capture: afterDrain.capture ?? null })
  check(id, 'final.no-fabricated-sidekick-completion', (facts.dbFinal?.handoffs ?? []).every((row) => row.kind !== 'complete') && acceptedBatches(facts.dbFinal).length === 0 && (facts.dbFinal?.acceptances ?? []).length === 0 && userTaskOpen(facts.dbFinal), { durable: durableSummary(facts.dbFinal) })
  check(id, 'final.sidekick-session-unanswered', (eventCounts(afterDrain.sidekickLog)['assistant/message'] ?? 0) === 0, { types: eventCounts(afterDrain.sidekickLog) })
  check(id, 'cleanup.host-verified', facts.cleanup?.host?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.host ?? null)
  if (classification === 'stream-closed') {
    facts.unreachableReason = 'the Host cancellation closed the held Sidekick provider stream before the late release, so a stale completion dispatch could not be produced headlessly; the conservative durable outcome is recorded'
  } else if (classification === 'stream-completed' && !dispatched) {
    facts.unreachableReason = 'the late completion reached the model boundary after the withdrawal, but the cancelled Sidekick turn did not dispatch the completion tool call, so the Fusion stale-generation refusal path was not exercised'
  }
}

/** S04-DUP: one native prompt request identity never becomes two occurrences. */
function s04DupChecks(facts) {
  const id = 'S04-DUP'
  const m = LIVE_MARKERS.S04
  const live = facts.live ?? {}
  const whileHeld = live.duplicateWhileHeld ?? {}
  const afterReplay = live.afterReplay ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host?.pid) && live.hostPid === facts.host?.pid, { spawned: facts.host?.pid ?? null, child: live.hostPid ?? null })
  check(id, 'duplicate.native-idempotency-accepted', whileHeld.secondAccepted === true && whileHeld.thirdAccepted === true && afterReplay.fourthAccepted === true, { second: whileHeld.secondAccepted ?? null, third: whileHeld.thirdAccepted ?? null, fourth: afterReplay.fourthAccepted ?? null })
  check(id, 'duplicate.single-provider-request', (afterReplay.duplicateRequests ?? []).filter((record) => record.phase === 'request-start').length === 1, { requests: afterReplay.duplicateRequests ?? null })
  check(id, 'duplicate.single-native-user-message', whileHeld.userMessages === 1 && afterReplay.userMessages === 1, { whileHeld: whileHeld.userMessages ?? null, final: afterReplay.userMessages ?? null })
  check(id, 'duplicate.single-durable-user-task', (facts.dbFinal?.userTasks ?? []).length === 1 && userTaskOpen(facts.dbFinal), durableSummary(facts.dbFinal)?.userTasks ?? null)
  check(id, 'duplicate.no-admission-or-acceptance', admissionRows(facts.dbFinal).length === 0 && acceptedUserTasks(facts.dbFinal).length === 0 && acceptedBatches(facts.dbFinal).length === 0, durableSummary(facts.dbFinal))
  check(id, 'duplicate.tail-request-completed', captureHas(afterReplay.capture, m.next, 'request-complete'), { capture: afterReplay.capture ?? null })
  check(id, 'cleanup.host-verified', facts.cleanup?.host?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.host ?? null)
}

/** S04-LOCK: admission transaction failure fails closed and later re-enters. */
function s04LockChecks(facts) {
  const id = 'S04-LOCK'
  const m = LIVE_MARKERS.S04
  const live = facts.live ?? {}
  const failure = live.admissionFailure ?? {}
  check(id, 'host.real-pid-recorded', Number.isInteger(facts.host?.pid) && live.hostPid === facts.host?.pid, { spawned: facts.host?.pid ?? null, child: live.hostPid ?? null })
  check(id, 'trusted-stop-accepted', live.stop?.result?.kind === 'success' && live.stop.result.text.includes('stopped'), live.stop ?? null)
  check(id, 'durable-stop-latch', Number(domainRow(live.durableAfterStop)?.stop_requested) === 1, { domain: durableSummary(live.durableAfterStop)?.collaborations ?? null })
  check(id, 'admission-failure.observed', typeof failure.failureNote === 'string' && failure.failureNote.includes('post-Stop user queue authorisation'), { note: failure.failureNote ?? null })
  check(id, 'admission-failure.no-provider-request', failure.afterFailureCount === failure.beforeFailureCount && !captureHas(failure.capture, m.queue, 'request-start') && !captureHas(failure.capture, m.next, 'request-start'), { before: failure.beforeFailureCount ?? null, after: failure.afterFailureCount ?? null })
  check(id, 'admission-failure.no-admission-row', (failure.admittedRows ?? []).length === 0, { admitted: failure.admittedRows ?? null })
  check(id, 'admission-failure.fail-closed', Number(domainRow(failure.durable)?.stop_requested) === 1 && failure.state?.running !== true && failure.failureNote.includes('database is locked'), { state: failure.state ?? null, domain: durableSummary(failure.durable)?.collaborations ?? null })
  check(id, 'recovery.lock-holder-exited', typeof live.lockRelease?.code === 'number', live.lockRelease ?? null)
  const recovered = live.admissionAfterRecovery ?? []
  check(id, 'recovery.admission-after-retry', recovered.length === 1 && Array.isArray(recovered[0]?.nativeMessageIds) && recovered[0].nativeMessageIds.length >= 1, { admitted: recovered })
  const afterRecovery = conversationSummary(live.afterRecovery?.capture)
  check(id, 'recovery.legal-request-after-retry', afterRecovery.some((record) => record.phase === 'request-start' && (record.marker === m.queue || record.marker === m.next || record.marker === m.next2)), { capture: afterRecovery })
  check(id, 'final.no-fabricated-acceptance', acceptedUserTasks(facts.dbFinal).length === 0 && acceptedBatches(facts.dbFinal).length === 0 && (facts.dbFinal?.acceptances ?? []).length === 0 && userTaskOpen(facts.dbFinal), durableSummary(facts.dbFinal))
  check(id, 'cleanup.host-verified', facts.cleanup?.host?.outcome === CleanupOutcome.VERIFIED_CLEAN, facts.cleanup?.host ?? null)
}

/** One live (single real Host, no crash) ordering case. */
async function runLiveCase(context, definition) {
  const id = definition.id
  const caseDir = join(RUN_ROOT, id)
  const home = join(caseDir, 'home')
  const phaseDir = join(caseDir, 'phase')
  const workspace = join(home, 'workspace')
  const databasePath = join(home, 'fusion-state.sqlite')
  const capturePath = join(caseDir, 'provider-capture.jsonl')
  const scriptPath = join(caseDir, 'live-script.json')
  const overlayPath = join(caseDir, 'overlay-live.yml')
  const resultPath = join(phaseDir, 'live-result.json')
  const driverErrorPath = join(phaseDir, 'driver-error.json')
  const releasePath = join(caseDir, 'release.marker')
  const lockReadyPath = join(caseDir, 'lock-ready.marker')
  const lockReleasePath = join(caseDir, 'lock-release.marker')
  mkdirSync(phaseDir, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  mkdirSync(join(home, 'documents', 'deepseek-harness', 'default-workspace'), { recursive: true })
  const facts = { caseId: id, title: definition.title, kind: 'live', caseDir, home, databasePath, capturePath, startedAt: new Date().toISOString(), artifact: null, host: null, live: null, dbFinal: null, finalLog: null, captureAfter: [], cleanup: { host: null }, error: null }
  try {
    if (!existsSync(PACK)) throw new Error('the frozen FR-Closeout packed candidate is missing: ' + PACK)
    const artifactBytes = readFileSync(PACK)
    facts.artifact = { path: PACK, bytes: artifactBytes.length, sha256: createHash('sha256').update(artifactBytes).digest('hex') }
    check(id, 'artifact.frozen-candidate', facts.artifact.sha256 === EXPECTED_PACK_SHA, { sha256: facts.artifact.sha256, expected: EXPECTED_PACK_SHA, bytes: facts.artifact.bytes })
    const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'], home)
    check(id, 'profile.initialized-from-web-template', init.code === 0, { code: init.code, output: init.output.slice(-1200) })
    if (init.code !== 0) throw new Error('the isolated profile was not created')
    const installCode = await installPluginProfile(PROFILE, home, PACK)
    const profileManifest = readJson(join(home, 'profiles', PROFILE, 'package.json'))
    const bundles = profileManifest?.dsh?.profile?.bundles ?? []
    check(id, 'plugin.packed-install', installCode === 0 && bundles.includes(PLUGIN_NAME), { code: installCode, bundles })
    if (installCode !== 0) throw new Error('the packed plugin did not install')
    writeJson(scriptPath, definition.script.map((entry) => entry.hold === 'release' ? { ...entry, releasePath } : entry))
    writeOverlay(overlayPath, {
      phase: 'live',
      scenario: definition.scenario,
      provider: 'mock',
      capturePath,
      scriptPath,
      markers: definition.markers,
      workspace,
      home,
      databasePath,
      phaseDir,
      agentPreset: 'fusion',
      phaseTag: id,
      releasePath,
      lockReadyPath,
      lockReleasePath,
    }, home, workspace, databasePath)
    const port = await freeTcpPort()
    facts.host = { port, spawnedAt: new Date().toISOString() }
    const host = await context.startHost({
      label: id + '-live',
      port,
      command: process.execPath,
      args: [DSH, '--patch', overlayPath, '--profile', PROFILE, '--no-open', '--port', String(port)],
      cwd: REPO,
      env: childEnv(home),
      readyTimeoutMs: 120_000,
      logLimit: 256 * 1024,
    })
    facts.host.managed = host
    facts.host.pid = host.pid
    facts.host.url = String(host.url).replace(/token=.*/u, 'token=redacted')
    check(id, 'host.ready', Number.isInteger(host.pid) && String(host.url).startsWith('http://127.0.0.1'), { pid: host.pid, url: facts.host.url })
    await waitForDriverFile(resultPath, driverErrorPath, 420_000)
    facts.live = readJson(resultPath)
    check(id, 'host.pid-identity', facts.live?.hostPid === host.pid, { reported: facts.live?.hostPid ?? null, spawned: host.pid })
    writeFileSync(join(caseDir, 'host-live.log'), host.log())
    facts.cleanup.host = await context.stopHost(host)
    check(id, 'cleanup.host-released', facts.cleanup.host.outcome === CleanupOutcome.VERIFIED_CLEAN && facts.cleanup.host.processExited === true, { outcome: facts.cleanup.host.outcome, processExited: facts.cleanup.host.processExited })
    facts.dbFinal = readDurable(databasePath)
    facts.captureAfter = readCapture(capturePath)
    facts.finalLog = sessionEvidence(home, String(facts.live?.sessionId ?? ''))
    writeJson(join(caseDir, 'durable-final.json'), durableSummary(facts.dbFinal))
    writeJson(join(caseDir, 'session-lead-final.json'), facts.finalLog)
    writeJson(join(caseDir, 'sqlite-final.json'), sqliteCheck(databasePath))
    copyDatabaseEvidence(caseDir, databasePath, 'state-final.sqlite')
  } catch (error) {
    facts.error = String(error instanceof Error ? error.stack : error)
    console.error('[' + id + '] live lane error: ' + facts.error)
    check(id, 'lane.completed-without-exception', false, facts.error.slice(0, 1800))
  } finally {
    if (facts.host?.managed !== undefined && facts.cleanup.host === null) {
      try {
        facts.cleanup.host = await context.stopHost(facts.host.managed)
      } catch (error) {
        facts.cleanup.host = { ok: false, outcome: CleanupOutcome.CLEANUP_ERROR, summary: String(error instanceof Error ? error.message : error) }
      }
      check(id, 'cleanup.host-released', facts.cleanup.host.outcome === CleanupOutcome.VERIFIED_CLEAN, { outcome: facts.cleanup.host.outcome, summary: facts.cleanup.host.summary ?? null })
    }
    if (facts.host?.managed !== undefined && !existsSync(join(caseDir, 'host-live.log'))) {
      try { writeFileSync(join(caseDir, 'host-live.log'), facts.host.managed.log()) } catch { /* the Host may already be gone; the log is best-effort here */ }
    }
  }
  if (facts.error === null) {
    try {
      definition.assert(facts)
    } catch (error) {
      check(id, 'assertions.completed-without-exception', false, String(error instanceof Error ? error.stack : error).slice(0, 1800))
    }
  }
  const caseChecks = checks.filter((row) => row.case === id)
  const failed = caseChecks.filter((row) => row.passed === false)
  const verdict = facts.error !== null || failed.length > 0 ? 'FAIL' : facts.unreachableReason === undefined ? 'PASS' : 'NOT RUN'
  const report = {
    id,
    title: definition.title,
    kind: 'live',
    verdict,
    startedAt: facts.startedAt,
    finishedAt: new Date().toISOString(),
    artifact: facts.artifact,
    host: { pid: facts.host?.pid ?? null, port: facts.host?.port ?? null, url: facts.host?.url ?? null },
    provider: { count: captureCount(facts.captureAfter), conversation: conversation(facts.captureAfter).map((record) => ({ marker: record.marker, phase: record.phase, sessionId: record.sessionId })) },
    live: facts.live,
    durable: { final: durableSummary(facts.dbFinal) },
    nativeLog: { finalTurns: analyzeTurns(facts.finalLog).map((turn) => ({ end: turn.endReason, assistant: turn.assistant.length, users: turn.userMarkers.map((text) => text.slice(0, 60)) })) },
    unreachableReason: facts.unreachableReason ?? null,
    cleanup: facts.cleanup,
    checks: caseChecks,
    evidence: caseDir,
  }
  writeJson(join(caseDir, 'case-report.json'), report)
  caseReports.push(report)
  return report
}

/** Case definitions: marker scripts, hold prompts, restart prompt and assertions. */
const CASES = [
  {
    id: 'S01-A',
    title: 'Lead host/provider in-flight SIGKILL',
    markers: [MARKERS.A.primary, MARKERS.A.next],
    holdScript: [{ marker: MARKERS.A.primary, hold: true }],
    restartScript: [{ marker: MARKERS.A.next, text: MARKERS.A.next + ': scripted completion after the crash and restart' }],
    holdPrompts: [{ text: MARKERS.A.primary + ': Fusion Lead, hold this legal model request open for the crash lane.' }],
    waitMarkers: [{ marker: MARKERS.A.primary, phase: 'held' }],
    newText: MARKERS.A.next + ': genuinely new trusted user send after the crash; answer it normally.',
    newMarker: MARKERS.A.next,
    sidekick: false,
    assert: s01aChecks,
  },
  {
    id: 'S01-B',
    title: 'Sidekick execution crash safety',
    markers: [MARKERS.B.primary, MARKERS.B.delegate, MARKERS.B.next],
    holdScript: [
      {
        marker: MARKERS.B.primary,
        tool: {
          name: 'run_code',
          args: {
            code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + MARKERS.B.delegate + ": run the delegated crash-lane Sidekick task' })",
            description: 'delegate the crash-lane Sidekick',
          },
        },
      },
      { marker: MARKERS.B.delegate, hold: true },
    ],
    restartScript: [{ marker: MARKERS.B.next, text: MARKERS.B.next + ': scripted completion after the crash and restart' }],
    holdPrompts: [{ text: MARKERS.B.primary + ': delegate one Sidekick batch, then keep it running for the crash lane.' }],
    waitMarkers: [{ marker: MARKERS.B.delegate, phase: 'held' }],
    newText: MARKERS.B.next + ': genuinely new trusted user send after the crash; answer it normally.',
    newMarker: MARKERS.B.next,
    sidekick: true,
    assert: s01bChecks,
  },
  {
    id: 'S01-C',
    title: 'Service-level queue release crash',
    markers: [MARKERS.C.first, MARKERS.C.second, MARKERS.C.third, MARKERS.C.next],
    holdScript: [
      { marker: MARKERS.C.first, hold: 'release' },
      { marker: MARKERS.C.second, hold: true },
    ],
    restartScript: [{ marker: MARKERS.C.next, text: MARKERS.C.next + ': scripted completion after the crash and restart' }],
    holdPrompts: [
      { text: MARKERS.C.first + ': first legal turn, wait for the native release boundary.' },
      { text: MARKERS.C.second + ': second real user occurrence queued behind the held turn.', mode: 'queue' },
      { text: MARKERS.C.third + ': third real user occurrence queued behind the held turn.', mode: 'queue' },
    ],
    waitMarkers: [{ marker: MARKERS.C.second, phase: 'held' }],
    queueObserve: { count: 2 },
    newText: MARKERS.C.next + ': genuinely new trusted user send after the crash; answer it normally.',
    newMarker: MARKERS.C.next,
    sidekick: false,
    assert: s01cChecks,
  },
  {
    id: 'S02',
    kind: 'live',
    title: 'Stop / claim / admission ordering',
    scenario: 'S02',
    markers: [LIVE_MARKERS.S02.primary1, LIVE_MARKERS.S02.queue1, LIVE_MARKERS.S02.queue2, LIVE_MARKERS.S02.next1, LIVE_MARKERS.S02.primary2, LIVE_MARKERS.S02.queue3, LIVE_MARKERS.S02.next2],
    script: [
      { marker: LIVE_MARKERS.S02.primary1, hold: 'abort' },
      { marker: LIVE_MARKERS.S02.primary2, hold: 'release' },
      { marker: LIVE_MARKERS.S02.queue3, hold: 'abort' },
      { marker: LIVE_MARKERS.S02.next1, tool: { name: 'run_code', args: { code: "return await tools.collab_task_select({ choice: 'continue-existing' })", description: 'select Continue A after the trusted Stop' } } },
      { marker: LIVE_MARKERS.S02.next2, tool: { name: 'run_code', args: { code: "return await tools.collab_task_select({ choice: 'continue-existing' })", description: 'select Continue A after the second trusted Stop' } } },
    ],
    assert: s02Checks,
  },
  {
    id: 'S03',
    kind: 'live',
    title: 'Late Sidekick completion after a trusted Stop',
    scenario: 'S03',
    markers: [LIVE_MARKERS.S03.primary, LIVE_MARKERS.S03.delegate, LIVE_MARKERS.S03.next],
    script: [
      { marker: LIVE_MARKERS.S03.primary, tool: { name: 'run_code', args: { code: "return await tools.collab_handoff({ kind: 'delegate', strategy: 'fresh', message: '" + LIVE_MARKERS.S03.delegate + ": delegated late-completion task' })", description: 'delegate the late-completion Sidekick' } } },
      { marker: LIVE_MARKERS.S03.delegate, hold: 'release', tool: { name: 'run_code', args: { code: "return await tools.collab_handoff({ kind: 'complete', message: 'M8B3-CRS3-LATE-COMPLETE: late completion of a withdrawn generation' })", description: 'late Sidekick completion' } } },
      { marker: LIVE_MARKERS.S03.next, tool: { name: 'run_code', args: { code: "return await tools.collab_task_select({ choice: 'continue-existing' })", description: 'select Continue A after the late-completion ordering' } } },
    ],
    assert: s03Checks,
  },
  {
    id: 'S04-DUP',
    kind: 'live',
    title: 'Duplicate / replayed native prompt identity',
    scenario: 'S04-DUP',
    markers: [LIVE_MARKERS.S04.duplicate, LIVE_MARKERS.S04.next],
    script: [
      { marker: LIVE_MARKERS.S04.duplicate, hold: 'release' },
    ],
    assert: s04DupChecks,
  },
  {
    id: 'S04-LOCK',
    kind: 'live',
    title: 'Admission transaction failure and legal re-entry',
    scenario: 'S04-LOCK',
    markers: [LIVE_MARKERS.S04.primary, LIVE_MARKERS.S04.queue, LIVE_MARKERS.S04.next, LIVE_MARKERS.S04.next2],
    script: [
      { marker: LIVE_MARKERS.S04.primary, hold: 'abort' },
      { marker: LIVE_MARKERS.S04.next, tool: { name: 'run_code', args: { code: "return await tools.collab_task_select({ choice: 'continue-existing' })", description: 'select Continue A after the failed admission' } } },
      { marker: LIVE_MARKERS.S04.next2, tool: { name: 'run_code', args: { code: "return await tools.collab_task_select({ choice: 'continue-existing' })", description: 'select Continue A after the storage recovered' } } },
    ],
    assert: s04LockChecks,
  },
]

/** The scenario cases this lane does not execute, reported honestly. */
const NOT_RUN_CASES = [
  { id: 'S03-AFTER-NEW-SEND', reason: 'Late Sidekick completion released only after the new trusted send was admitted: not implemented in this iteration; the before-new-send reachability probe is reported separately.' },
  { id: 'S04-LOCK-REVOKED', reason: 'Single-writer lock revocation / storage takeover: no public headless seam to revoke the plugin lock without modifying production; not implemented.' },
  { id: 'S04-UNLOAD', reason: 'Plugin unload before/after admission: this lane mounts its driver through the same profile as the Fusion rows, so a headless unload would dispose the driver itself; no public loader disposal path was used in this iteration.' },
]

/** Write the hold/restart overlay files of one case. */
function writeOverlay(path, childConfig, home, workspace, databasePath) {
  const lines = []
  lines.push('- insert:')
  lines.push('    - id: fusion-m8b3-closeout-crash')
  lines.push('      name: ' + yamlInline(CHILD))
  lines.push('      config:')
  lines.push(yamlBlock(childConfig, 8))
  const overrides = [
    ['agent-default-model', { provider: 'mock', model: 'mock-lead' }],
    ['agent-preset-registry', { default: 'fusion' }],
    ['workspace-controller', { documentsDirectory: join(home, 'documents') }],
    ['sandbox-policy', { mode: 'danger-full-access', workspaceRoot: workspace }],
    ['approval', { policy: 'never' }],
    ['dsh-fusion-preset-service', { databasePath: databasePath, routing: { sidekick: { provider: 'mock', model: 'mock-sidekick', reasoningEffort: 'high' } } }],
  ]
  for (const entry of overrides) {
    lines.push('- id: ' + yamlInline(entry[0]))
    lines.push('  config:')
    lines.push(yamlBlock(entry[1], 4))
  }
  writeFileSync(path, lines.join('\n') + '\n')
}

/** One case run: isolated home, real Host SIGKILL, restart, driver phases, assertions. */
async function runCase(context, definition) {
  const id = definition.id
  const caseDir = join(RUN_ROOT, id)
  const home = join(caseDir, 'home')
  const phaseDir = join(caseDir, 'phase')
  const workspace = join(home, 'workspace')
  const databasePath = join(home, 'fusion-state.sqlite')
  const capturePath = join(caseDir, 'provider-capture.jsonl')
  const holdScriptPath = join(caseDir, 'hold-script.json')
  const restartScriptPath = join(caseDir, 'restart-script.json')
  const holdOverlayPath = join(caseDir, 'overlay-hold.yml')
  const restartOverlayPath = join(caseDir, 'overlay-restart.yml')
  const phase1CreatedPath = join(phaseDir, 'phase1-created.json')
  const phase1ReadyPath = join(phaseDir, 'phase1-ready.json')
  const phase2ReadyPath = join(phaseDir, 'phase2-ready.json')
  const phase2ResultPath = join(phaseDir, 'phase2-result.json')
  const driverErrorPath = join(phaseDir, 'driver-error.json')
  const triggerPath = join(caseDir, 'send-trigger.marker')
  const releasePath = join(caseDir, 'release.marker')
  mkdirSync(phaseDir, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  mkdirSync(join(home, 'documents', 'deepseek-harness', 'default-workspace'), { recursive: true })
  const facts = { caseId: id, title: definition.title, caseDir, home, databasePath, capturePath, startedAt: new Date().toISOString(), checks: [], artifact: null, host1: null, host2: null, kill: null, phase1: null, phase2: null, dbCrashed: null, dbFinal: null, finalLog: null, finalSidekickLog: null, crashSidekickSessionId: null, preKillCapture: [], restartedCaptureBeforeSend: [], captureAfter: [], crashLog: null, crashCapture: null, sidekickCrashLog: null, sidekickRestartLog: null, cleanup: { crash: null, restart: null }, error: null }
  try {
    if (!existsSync(PACK)) throw new Error('the frozen FR-Closeout packed candidate is missing: ' + PACK)
    const artifactBytes = readFileSync(PACK)
    facts.artifact = { path: PACK, bytes: artifactBytes.length, sha256: createHash('sha256').update(artifactBytes).digest('hex') }
    check(id, 'artifact.frozen-candidate', facts.artifact.sha256 === EXPECTED_PACK_SHA, { sha256: facts.artifact.sha256, expected: EXPECTED_PACK_SHA, bytes: facts.artifact.bytes })
    const init = await runDsh(['--profile', PROFILE, '--from-default-profile', 'web', '--dump-config'], home)
    check(id, 'profile.initialized-from-web-template', init.code === 0, { code: init.code, output: init.output.slice(-1200) })
    if (init.code !== 0) throw new Error('the isolated profile was not created')
    const installCode = await installPluginProfile(PROFILE, home, PACK)
    const profileManifest = readJson(join(home, 'profiles', PROFILE, 'package.json'))
    const bundles = profileManifest?.dsh?.profile?.bundles ?? []
    check(id, 'plugin.packed-install', installCode === 0 && bundles.includes(PLUGIN_NAME), { code: installCode, bundles })
    if (installCode !== 0) throw new Error('the packed plugin did not install')
    // Scripts of the two phases.
    writeJson(holdScriptPath, definition.holdScript.map((entry) => entry.hold === 'release' ? { ...entry, releasePath } : entry))
    writeJson(restartScriptPath, definition.restartScript)
    const common = { provider: 'mock', capturePath, workspace, home, databasePath, phaseDir, agentPreset: 'fusion', phaseTag: id }
    writeOverlay(holdOverlayPath, {
      ...common,
      phase: 'hold',
      scriptPath: holdScriptPath,
      markers: definition.markers,
      prompts: definition.holdPrompts,
      waitMarkers: definition.waitMarkers,
      ...(definition.queueObserve === undefined ? {} : { queueObserve: definition.queueObserve }),
      ...(definition.queueObserve === undefined ? {} : { releasePath }),
    }, home, workspace, databasePath)
    // Phase 1: real Host child.
    const port1 = await freeTcpPort()
    facts.host1 = { port: port1, spawnedAt: new Date().toISOString() }
    const host1 = await context.startHost({
      label: id + '-hold',
      port: port1,
      command: process.execPath,
      args: [DSH, '--patch', holdOverlayPath, '--profile', PROFILE, '--no-open', '--port', String(port1)],
      cwd: REPO,
      env: childEnv(home),
      readyTimeoutMs: 120_000,
      logLimit: 256 * 1024,
    })
    facts.host1.managed = host1
    facts.host1.pid = host1.pid
    facts.host1.url = String(host1.url).replace(/token=.*/u, 'token=redacted')
    check(id, 'host1.ready', Number.isInteger(host1.pid) && String(host1.url).startsWith('http://127.0.0.1'), { pid: host1.pid, url: facts.host1.url })
    await waitForDriverFile(phase1ReadyPath, driverErrorPath, 300_000)
    facts.phase1 = {
      created: readJson(phase1CreatedPath),
      ready: readJson(phase1ReadyPath),
    }
    writeFileSync(join(caseDir, 'host-hold.log'), host1.log())
    facts.preKillCapture = readCapture(capturePath)
    // The provider must be inside the held stream before the parent kills.
    check(id, 'provider.hold-marker-observed', definition.waitMarkers.every((wait) => marked(facts.preKillCapture, wait.marker, wait.phase ?? 'held').length === 1), { capture: conversation(facts.preKillCapture).map((record) => ({ marker: record.marker, phase: record.phase, sessionId: record.sessionId })) })
    // Real SIGKILL from this parent process.
    const aliveBefore = isPidAlive(host1.pid)
    const exitPromise = new Promise((resolve) => {
      if (host1.exited) {
        resolve({ ...host1.exitInfo, alreadyExited: true })
        return
      }
      host1.child.once('exit', (code, signal) => resolve({ code, signal }))
    })
    const killPid = host1.pid
    const killAt = new Date().toISOString()
    process.kill(killPid, 'SIGKILL')
    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 20_000))
    const exit = await Promise.race([exitPromise, timeoutPromise])
    facts.kill = { pid: killPid, aliveBefore, sentAt: killAt, exit }
    check(id, 'kill.sigkill-exit-observed', exit.signal === 'SIGKILL' && exit.code === null && exit.timeout !== true, { exit, aliveBefore })
    // Crash-time durable and native facts, read from the dead Host's files.
    facts.crashCapture = readCapture(capturePath)
    facts.dbCrashed = readDurable(databasePath)
    const leadSessionId = String(facts.phase1?.created?.sessionId ?? '')
    facts.crashLog = sessionEvidence(home, leadSessionId)
    const sidekickSessionId = String(marked(facts.preKillCapture, MARKERS.B.delegate)[0]?.sessionId ?? '')
    facts.crashSidekickSessionId = sidekickSessionId === '' ? null : sidekickSessionId
    if (sidekickSessionId !== '') facts.sidekickCrashLog = sessionEvidence(home, sidekickSessionId)
    writeJson(join(caseDir, 'durable-crashed.json'), durableSummary(facts.dbCrashed))
    writeJson(join(caseDir, 'session-lead-crash.json'), facts.crashLog)
    if (facts.sidekickCrashLog !== null) writeJson(join(caseDir, 'session-sidekick-crash.json'), facts.sidekickCrashLog)
    writeJson(join(caseDir, 'sqlite-crashed.json'), sqliteCheck(databasePath))
    copyDatabaseEvidence(caseDir, databasePath, 'state-crashed.sqlite')
    // Cleanup proof for the killed Host.
    facts.cleanup.crash = await context.stopHost(host1)
    check(id, 'cleanup.crash-released', facts.cleanup.crash.outcome === CleanupOutcome.VERIFIED_CLEAN && facts.cleanup.crash.processExited === true, { outcome: facts.cleanup.crash.outcome, processExited: facts.cleanup.crash.processExited, portReleased: facts.cleanup.crash.portReleased })
    // Phase 2: restart the real Host against the same home.
    const port2 = await freeTcpPort()
    writeOverlay(restartOverlayPath, {
      ...common,
      phase: 'restart',
      scriptPath: restartScriptPath,
      markers: [...definition.markers, definition.newMarker],
      sessionId: leadSessionId,
      newText: definition.newText,
      newMarker: definition.newMarker,
      triggerPath,
    }, home, workspace, databasePath)
    facts.host2 = { port: port2, spawnedAt: new Date().toISOString() }
    const host2 = await context.startHost({
      label: id + '-restart',
      port: port2,
      command: process.execPath,
      args: [DSH, '--patch', restartOverlayPath, '--profile', PROFILE, '--no-open', '--port', String(port2)],
      cwd: REPO,
      env: childEnv(home),
      readyTimeoutMs: 120_000,
      logLimit: 256 * 1024,
    })
    facts.host2.managed = host2
    facts.host2.pid = host2.pid
    facts.host2.url = String(host2.url).replace(/token=.*/u, 'token=redacted')
    check(id, 'host2.ready-new-process', Number.isInteger(host2.pid) && host2.pid !== host1.pid && String(host2.url).startsWith('http://127.0.0.1'), { pid: host2.pid, previous: host1.pid })
    await waitForDriverFile(phase2ReadyPath, driverErrorPath, 300_000)
    facts.phase2 = { ready: readJson(phase2ReadyPath) }
    check(id, 'host2.pid-identity', facts.phase2.ready?.hostPid === host2.pid, { reported: facts.phase2.ready?.hostPid ?? null, spawned: host2.pid })
    facts.sidekickRestartLog = facts.crashSidekickSessionId === null ? null : sessionEvidence(home, facts.crashSidekickSessionId)
    facts.restartedCaptureBeforeSend = readCapture(capturePath)
    // The restart Host must not have started an old-turn request before the new
    // trusted send; the driver re-reads the count immediately before prompting.
    writeFileSync(triggerPath, 'send ' + new Date().toISOString() + '\n')
    await waitForDriverFile(phase2ResultPath, driverErrorPath, 300_000)
    facts.phase2.result = readJson(phase2ResultPath)
    writeFileSync(join(caseDir, 'host-restart.log'), host2.log())
    writeJson(join(caseDir, 'session-lead-driver-post.json'), facts.phase2.result?.sessionLog ?? null)
    // Stop the restarted Host before reading the final authoritative facts: the
    // native Session log is buffered while the process runs, so only the closed
    // log proves the final turn state without a timing assumption.
    facts.cleanup.restart = await context.stopHost(host2)
    check(id, 'cleanup.restart-released', facts.cleanup.restart.outcome === CleanupOutcome.VERIFIED_CLEAN, { outcome: facts.cleanup.restart.outcome, processExited: facts.cleanup.restart.processExited, portReleased: facts.cleanup.restart.portReleased })
    facts.dbFinal = readDurable(databasePath)
    facts.captureAfter = readCapture(capturePath)
    facts.finalLog = sessionEvidence(home, leadSessionId)
    writeJson(join(caseDir, 'durable-final.json'), durableSummary(facts.dbFinal))
    writeJson(join(caseDir, 'session-lead-final.json'), facts.finalLog)
    if (facts.crashSidekickSessionId !== null) {
      facts.finalSidekickLog = sessionEvidence(home, facts.crashSidekickSessionId)
      writeJson(join(caseDir, 'session-sidekick-after.json'), facts.finalSidekickLog)
    }
    writeJson(join(caseDir, 'sqlite-final.json'), sqliteCheck(databasePath))
    copyDatabaseEvidence(caseDir, databasePath, 'state-final.sqlite')
  } catch (error) {
    facts.error = String(error instanceof Error ? error.stack : error)
    console.error('[' + id + '] lane error: ' + facts.error)
    check(id, 'lane.completed-without-exception', false, facts.error.slice(0, 1800))
  } finally {
    for (const slot of ['restart', 'crash']) {
      const host = facts[slot === 'restart' ? 'host2' : 'host1']?.managed ?? null
      if (host === null || facts.cleanup[slot] !== null) continue
      try {
        facts.cleanup[slot] = await context.stopHost(host)
      } catch (error) {
        facts.cleanup[slot] = { ok: false, outcome: CleanupOutcome.CLEANUP_ERROR, summary: String(error instanceof Error ? error.message : error) }
      }
      check(id, 'cleanup.' + slot + '-released', facts.cleanup[slot].outcome === CleanupOutcome.VERIFIED_CLEAN, { outcome: facts.cleanup[slot].outcome, summary: facts.cleanup[slot].summary ?? null })
    }
    if (facts.phase1 === null && existsSync(join(caseDir, 'host-hold.log')) === false && facts.host1?.managed !== undefined) {
      try { writeFileSync(join(caseDir, 'host-hold.log'), facts.host1.managed.log()) } catch { /* the Host may already be gone; the evidence is best-effort here */ }
    }
  }
  if (facts.error === null) {
    try {
      definition.assert(facts)
    } catch (error) {
      check(id, 'assertions.completed-without-exception', false, String(error instanceof Error ? error.stack : error).slice(0, 1800))
    }
  }
  const caseChecks = checks.filter((row) => row.case === id)
  const failed = caseChecks.filter((row) => row.passed === false)
  const verdict = facts.error !== null || failed.length > 0 ? 'FAIL' : 'PASS'
  const report = {
    id,
    title: definition.title,
    verdict,
    startedAt: facts.startedAt,
    finishedAt: new Date().toISOString(),
    artifact: facts.artifact,
    host: { holdPid: facts.host1?.pid ?? null, restartPid: facts.host2?.pid ?? null },
    kill: facts.kill,
    provider: {
      killCapture: conversation(facts.preKillCapture).map((record) => ({ marker: record.marker, phase: record.phase, sessionId: record.sessionId, pid: record.pid })),
      beforeSendCount: captureCount(facts.restartedCaptureBeforeSend),
      afterCount: captureCount(facts.captureAfter),
      after: conversation(facts.captureAfter).map((record) => ({ marker: record.marker, phase: record.phase, sessionId: record.sessionId })),
    },
    sessions: { lead: facts.phase1?.created?.sessionId ?? null, sidekick: facts.crashSidekickSessionId },
    durable: {
      crashed: durableSummary(facts.dbCrashed),
      recovered: durableSummary(facts.phase2?.ready?.durable ?? null),
      final: durableSummary(facts.dbFinal),
    },
    recovery: facts.phase2?.ready?.recovery ?? null,
    recoveryReport: facts.phase2?.ready?.recovery ?? null,
    nativeLog: {
      crashedTurns: analyzeTurns(facts.crashLog).map((turn) => ({ end: turn.endReason, assistant: turn.assistant.length, users: turn.userMarkers.map((text) => text.slice(0, 60)) })),
      finalTurns: analyzeTurns(facts.finalLog).map((turn) => ({ end: turn.endReason, assistant: turn.assistant.length, users: turn.userMarkers.map((text) => text.slice(0, 60)) })),
    },
    cleanup: facts.cleanup,
    checks: caseChecks,
    evidence: caseDir,
  }
  writeJson(join(caseDir, 'case-report.json'), report)
  caseReports.push(report)
  return report
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

const args = process.argv.slice(2)
const requested = args.filter((arg) => arg.startsWith('--case=')).map((arg) => arg.slice('--case='.length))
const selected = requested.length === 0 ? CASES : CASES.filter((definition) => requested.includes(definition.id))
if (requested.length > 0 && selected.length === 0) {
  console.error('no implemented case matches: ' + requested.join(', '))
  process.exit(2)
}
mkdirSync(RUN_ROOT, { recursive: true })
const context = createRunContext({ label: 'm8-b3-closeout-crash', summaryPath: join(RUN_ROOT, 'browser-run.json') })
context.installSignalHandlers()
let runCleanup = null
try {
  for (const definition of selected) {
    if (definition.kind === 'live') await runLiveCase(context, definition)
    else await runCase(context, definition)
  }
} catch (error) {
  console.error('lane aborted: ' + String(error instanceof Error ? error.stack : error))
} finally {
  try {
    runCleanup = await context.shutdown()
  } catch (error) {
    runCleanup = { ok: false, outcome: CleanupOutcome.CLEANUP_ERROR, error: String(error instanceof Error ? error.message : error) }
  }
}

const executedIds = selected.map((definition) => definition.id)
const runVerdict = caseReports.some((report) => report.verdict === 'FAIL') || caseReports.length !== executedIds.length
  ? 'FAIL'
  : caseReports.some((report) => report.verdict === 'NOT RUN') ? 'PASS WITH NOT RUN' : 'PASS'
const runReport = {
  schemaVersion: 1,
  runId,
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform + ' ' + process.arch,
  artifact: selected.length === 0 ? null : caseReports[0]?.artifact ?? null,
  profile: PROFILE,
  evidenceRoot: RUN_ROOT,
  cleanup: { hosts: caseReports.map((report) => ({ case: report.id, ...report.cleanup })), run: runCleanup === null ? null : { ok: runCleanup.ok, outcome: runCleanup.outcome, reports: runCleanup.reports?.map((entry) => ({ label: entry.label, outcome: entry.outcome })) ?? [] } },
  cases: caseReports.map((report) => ({ id: report.id, kind: report.kind ?? 'crash', verdict: report.verdict, checks: report.checks.length, failed: report.checks.filter((row) => row.passed === false).map((row) => row.id), hostPid: report.host?.holdPid ?? report.host?.pid ?? null, hostRestartPid: report.host?.restartPid ?? null, kill: report.kill?.exit ?? null, unreachableReason: report.unreachableReason ?? null, evidence: report.evidence })),
  notRun: NOT_RUN_CASES,
  verdict: runVerdict,
  failures: failures.map((row) => ({ case: row.case, id: row.id, detail: row.detail })),
}
writeJson(join(RUN_ROOT, 'run-report.json'), runReport)
writeJson(join(RUN_ROOT, 'checks.json'), { checks, failures, notRun: NOT_RUN_CASES })
console.log('')
console.log('[M8B3-CRASH] ' + runVerdict + ' — ' + caseReports.map((report) => report.id + '=' + report.verdict).join(' ') + '; evidence: ' + RUN_ROOT)
process.exit(runVerdict === 'FAIL' ? 1 : 0)
