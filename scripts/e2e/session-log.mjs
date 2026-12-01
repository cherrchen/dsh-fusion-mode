/**
 * Persisted Session-log reading for the FC-05 lifecycle evidence.
 *
 * A JSONL session artifact is a sequence of independently flushed zstd frames;
 * Node's one-shot decoder stops after the first frame, so the header-only
 * prefix would hide the approval and turn events a lifecycle assertion needs.
 * This reader decodes every frame in order and returns the events the Host
 * durably appended before the frame boundary.
 *
 * @module scripts/e2e/session-log
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'

/** Zstandard frame magic number (little-endian 0xFD2FB528). */
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd]

/**
 * Decode every zstd frame appended to one session artifact.
 * @param file - absolute session artifact path.
 * @returns the concatenated JSONL text; a truncated trailing frame is skipped.
 */
export function decodeSessionFrames(file) {
  const bytes = readFileSync(file)
  const starts = []
  for (let index = 0; index + 4 <= bytes.length; index += 1) {
    if (bytes[index] !== ZSTD_MAGIC[0] || bytes[index + 1] !== ZSTD_MAGIC[1]
      || bytes[index + 2] !== ZSTD_MAGIC[2] || bytes[index + 3] !== ZSTD_MAGIC[3]) continue
    starts.push(index)
  }
  if (starts.length === 0) return bytes.toString('utf8')
  let text = ''
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const end = index + 1 < starts.length ? starts[index + 1] : bytes.length
    try {
      text += zstdDecompressSync(bytes.subarray(start, end)).toString('utf8')
    } catch {
      // A frame that was still being written is not a complete event; the
      // already committed prefix remains the durable evidence.
    }
  }
  return text
}

/**
 * Read every persisted Session under one isolated DSH home.
 * @param home - isolated DSH home.
 * @returns one { id, events } entry per Session artifact, oldest directory order.
 */
export function readSessions(home) {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return []
  const sessions = []
  for (const bucket of readdirSync(root)) {
    for (const entry of readdirSync(join(root, bucket))) {
      const file = join(root, bucket, entry, 'session.v4.jsonl.zstd')
      if (!existsSync(file)) continue
      const events = decodeSessionFrames(file).trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      sessions.push({ id: entry, events })
    }
  }
  return sessions
}

/**
 * Read the committed events of one Session.
 * @param home - isolated DSH home.
 * @param sessionId - native Session id.
 * @returns the events, or an empty list when the Session is not persisted.
 */
export function readSession(home, sessionId) {
  return readSessions(home).find(session => session.id === sessionId)?.events ?? []
}

/**
 * Wait until one Session's persisted events satisfy a predicate.
 *
 * The Host flushes a child Session while it disposes the Agent, so the
 * artifact becomes readable shortly after a live plugin unload. The wait is
 * bounded; a missing fact is returned as the last observation, never assumed.
 * @param home - isolated DSH home.
 * @param sessionId - native Session id.
 * @param predicate - condition over the persisted events.
 * @param timeoutMs - bounded wait.
 * @returns the last observed events.
 */
export async function waitForSessionEvents(home, sessionId, predicate, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let observed = []
  while (Date.now() < deadline) {
    observed = readSession(home, sessionId)
    if (predicate(observed)) return observed
    await new Promise(resolveSleep => setTimeout(resolveSleep, 250))
  }
  return observed
}

/**
 * One approval occurrence as the native Session log records it.
 * @param events - persisted Session events.
 * @param nativeRequestId - native ApprovalRequestId of the occurrence.
 * @returns the asked/decided sequences and the turn boundary facts.
 */
export function approvalOccurrence(events, nativeRequestId) {
  const asked = events
    .filter(event => event.type === 'approval/asked' && event.data !== null && event.data !== undefined && event.data.id === nativeRequestId)
    .map(event => event.seq)
  const decided = events
    .filter(event => event.type === 'approval/decided' && event.data !== null && event.data !== undefined && event.data.id === nativeRequestId)
    .map(event => ({ seq: event.seq, outcome: event.data.outcome }))
  return { asked, decided, ...turnBoundary(events, asked[0] ?? null) }
}

/**
 * Resolve the Native Turn boundary around one event sequence.
 * @param events - persisted Session events.
 * @param seq - sequence the turn must contain; null yields an empty boundary.
 * @returns the enclosing turn start, the first turn end after it, and later starts.
 */
export function turnBoundary(events, seq) {
  if (seq === null || seq === undefined) return { enclosingTurnStart: null, turnEndAfter: null, turnStartsAfterEnd: [] }
  let enclosingTurnStart = null
  for (const event of events) {
    if (event.type !== 'turn/start') continue
    if (event.seq > seq) break
    enclosingTurnStart = event.seq
  }
  let turnEndAfter = null
  for (const event of events) {
    if (event.type !== 'turn/end' || event.seq <= seq) continue
    turnEndAfter = event.seq
    break
  }
  const turnStartsAfterEnd = turnEndAfter === null
    ? []
    : events.filter(event => event.type === 'turn/start' && event.seq > turnEndAfter).map(event => event.seq)
  return { enclosingTurnStart, turnEndAfter, turnStartsAfterEnd }
}

/**
 * One tool occurrence as the persisted call and result events record it.
 * @param events - persisted Session events.
 * @param toolName - native tool name.
 * @returns call-phase and result-phase occurrences in sequence order.
 */
export function toolOccurrence(events, toolName) {
  const calls = events
    .filter(event => (event.type === 'tool/call' || event.type === 'tool/ptc-dispatch-start')
      && event.data !== null && event.data !== undefined && event.data.name === toolName)
    .map(event => ({ type: event.type, seq: event.seq }))
  const results = events
    .filter(event => (event.type === 'tool/result' || event.type === 'tool/ptc-dispatch')
      && event.data !== null && event.data !== undefined && event.data.name === toolName)
    .map(event => ({
      type: event.type,
      seq: event.seq,
      isError: event.data.isError === true,
      errorCode: event.data.error !== null && event.data.error !== undefined ? String(event.data.error.code ?? '') : '',
      text: resultText(event.data),
    }))
  return { calls, results }
}

/**
 * Render the text blocks of one tool result payload.
 * @param data - result event payload.
 * @returns the concatenated text content.
 */
function resultText(data) {
  const content = Array.isArray(data.content) ? data.content : []
  return content
    .filter(block => block !== null && block !== undefined && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}
