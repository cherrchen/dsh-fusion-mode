/**
 * Normalization of real native DSH session events into raw tool-call evidence.
 *
 * The durable Session log is the only authority for what a native tool call was
 * and what it returned. This module turns one such event into one normalized
 * occurrence. It performs no I/O and keeps no state, and it never consults the
 * outer `run_code` return value. Pairing is the evidence index's job, so a
 * result occurrence carries only the identity its own event proves.
 *
 * A payload that does not fit the caller's byte budget is retained as a prefix
 * cut on a UTF-8 boundary and marked with a trailing `[truncated]` marker; the
 * occurrence then reports `truncated` completeness instead of claiming `full`.
 *
 * @module @dsh-fusion-preset/host/evidence/occurrence
 */

import { createHash } from 'node:crypto'
import { utf8ByteLength } from '@dsh-fusion-preset/contracts'
import type { EvidenceCategory, EvidenceCompleteness, EvidenceResultStatus } from '@dsh-fusion-preset/contracts'

/** Tool-name prefix of the collaboration control surface. */
const CONTROL_TOOL_PREFIX = 'collab_'

/** Prefix of every derived evidence identity. */
const EVIDENCE_ID_PREFIX = 'ev_'

/** Number of hexadecimal digest characters kept in a derived evidence identity. */
const EVIDENCE_ID_HEX_LENGTH = 32

/** Marker appended to a payload retained under its byte budget. */
const TRUNCATION_MARKER = '[truncated]'

/** Number of characters retained in the single-line arguments preview. */
const PREVIEW_CHARACTERS = 200

/** Payload order of a call occurrence; only the arguments exist there. */
const CALL_PAYLOAD_ORDER: readonly ('result' | 'arguments')[] = ['arguments']

/** Payload order of a result occurrence; the result is the payload a settle records. */
const RESULT_PAYLOAD_ORDER: readonly ('result' | 'arguments')[] = ['result', 'arguments']

/**
 * One durable session event offered to the normalizer.
 *
 * The event fields mirror the durable Session envelope: the payload is `unknown`
 * because it arrives from replayable log data and is validated here.
 */
export interface EvidenceEventInput {
  /** Native Session the event belongs to. */
  sessionId: string
  /** Durable event exactly as the Session log recorded it. */
  event: {
    /** Durable event discriminator. */
    type: string
    /** Monotonic Session sequence of the event. */
    seq: number
    /** Event payload. */
    data: unknown
  }
}

/** One normalized raw-tool-call occurrence derived from one session event. */
export interface EvidenceOccurrence {
  /** Native Session that issued the call. */
  nativeSessionId: string
  /** Native call identity inside that Session; never assumed globally unique. */
  nativeCallId: string
  /** Root call identity of the execution tree, for a nested PTC call. */
  rootCallId: string | null
  /** Parent call identity of a nested PTC call. */
  parentCallId: string | null
  /** Opaque nested call identity of a PTC call. */
  subCallId: string | null
  /** Session sequence of the call event, when this occurrence observed it. */
  callEventSeq: number | null
  /** Session sequence of the result event, when this occurrence observed it. */
  resultEventSeq: number | null
  /** Session sequence of the event that created this occurrence; part of its identity. */
  occurrenceSeq: number
  /** Native tool name; empty for a result occurrence whose event carries no name. */
  toolName: string
  /** Work or control classification of {@link toolName}. */
  category: EvidenceCategory
  /** Retained raw arguments JSON, or null when the event carried none. */
  argumentsJson: string | null
  /** Retained raw result JSON, or null when the event carried none. */
  resultJson: string | null
  /** Native failure text, when the event recorded structured failure detail. */
  errorText: string | null
  /** Business result status. */
  resultStatus: EvidenceResultStatus
  /** Completeness of the retained payloads. */
  completeness: EvidenceCompleteness
  /** sha256 hex of the retained payload pair, or null when neither was retained. */
  contentHash: string | null
  /** UTF-8 byte length of the retained arguments plus result. */
  bytes: number
  /** First characters of the single-line arguments rendering, or an empty string. */
  preview: string
}

/**
 * Classify one native tool call as collaboration control or ordinary work.
 * @param toolName - native tool name.
 * @returns `control` for the `collab_` surface and `work` for every other tool.
 */
export function classifyToolCall(toolName: string): EvidenceCategory {
  return toolName.startsWith(CONTROL_TOOL_PREFIX) ? 'control' : 'work'
}

/**
 * Derive the stable identity of one real call occurrence.
 *
 * The identity hashes the Lead scope, the native Session, the native call id and
 * the occurrence sequence, so two domains that reuse a native call id do not
 * collide and the same occurrence always produces the same id.
 * @param leadSessionId - Lead Session that owns the collaboration domain.
 * @param nativeSessionId - Session that issued the call.
 * @param nativeCallId - native call identity inside that Session.
 * @param occurrenceSeq - Session sequence of the first observed event.
 * @returns `ev_` followed by 32 lowercase hexadecimal digest characters.
 */
export function deriveEvidenceId(
  leadSessionId: string,
  nativeSessionId: string,
  nativeCallId: string,
  occurrenceSeq: number,
): string {
  const material = [leadSessionId, nativeSessionId, nativeCallId, String(occurrenceSeq)].join('\u0000')
  return EVIDENCE_ID_PREFIX + sha256Hex(material).slice(0, EVIDENCE_ID_HEX_LENGTH)
}

/**
 * Normalize one durable session event into one raw-evidence occurrence.
 *
 * Handled events are the outer `tool/call` and `tool/result` and the nested PTC
 * `tool/ptc-dispatch-start` and `tool/ptc-dispatch`. The result reports the
 * phase and the occurrence; pairing the two phases and attributing them to a
 * collaboration domain belong to the evidence index.
 * @param input - Session identity and the durable event to normalize.
 * @param budgetBytes - maximum UTF-8 bytes of payload retained per occurrence.
 * @returns the phased occurrence, or null for an unknown event type or malformed data.
 */
export function normalizeEvidenceEvent(
  input: EvidenceEventInput,
  budgetBytes: number,
): { phase: 'call' | 'result'; occurrence: EvidenceOccurrence } | null {
  const { event } = input
  if (!isSequenceNumber(event.seq)) return null
  switch (event.type) {
    case 'tool/call': {
      const occurrence = normalizeToolCall(input.sessionId, event.seq, event.data, budgetBytes)
      return occurrence === null ? null : { phase: 'call', occurrence }
    }
    case 'tool/result': {
      const occurrence = normalizeToolResult(input.sessionId, event.seq, event.data, budgetBytes)
      return occurrence === null ? null : { phase: 'result', occurrence }
    }
    case 'tool/ptc-dispatch-start': {
      const occurrence = normalizePtcDispatchStart(input.sessionId, event.seq, event.data, budgetBytes)
      return occurrence === null ? null : { phase: 'call', occurrence }
    }
    case 'tool/ptc-dispatch': {
      const occurrence = normalizePtcDispatch(input.sessionId, event.seq, event.data, budgetBytes)
      return occurrence === null ? null : { phase: 'result', occurrence }
    }
    default:
      return null
  }
}

/** Payloads retained for one occurrence after the byte budget is applied. */
interface RetainedPayloads {
  /** Retained arguments JSON, or null. */
  readonly argumentsJson: string | null
  /** Retained result JSON, or null. */
  readonly resultJson: string | null
  /** Completeness of the retained payloads. */
  readonly completeness: EvidenceCompleteness
  /** Hash of the retained payload pair, or null when neither was retained. */
  readonly contentHash: string | null
  /** UTF-8 byte length of the retained payloads. */
  readonly bytes: number
  /** Bounded single-line arguments preview. */
  readonly preview: string
}

/** Identity fields one durable event proves about an occurrence. */
interface OccurrenceIdentity {
  readonly nativeCallId: string
  readonly rootCallId: string | null
  readonly parentCallId: string | null
  readonly subCallId: string | null
  readonly callEventSeq: number | null
  readonly resultEventSeq: number | null
  readonly occurrenceSeq: number
  readonly toolName: string
  readonly resultStatus: EvidenceResultStatus
  readonly errorText: string | null
}

/** One read of an optional JSON payload from durable event data. */
interface PayloadRead {
  /** Whether the source carried the property at all. */
  readonly present: boolean
  /** Serialized JSON text; null while present means the value is not durable JSON. */
  readonly text: string | null
}

/** One read of the optional structured `error` payload. */
interface ErrorRead {
  /** Whether the source carried the `error` property at all. */
  readonly present: boolean
  /** Object view of the error, or null when it is not a plain object. */
  readonly record: Record<string, unknown> | null
}

/** One nested PTC call identity plus the payload record it came from. */
interface PtcCallIdentity {
  readonly record: Record<string, unknown>
  readonly rootCallId: string
  readonly parentCallId: string
  readonly subCallId: string
  readonly toolName: string
}

/**
 * Normalize an outer model-requested tool call.
 * @param nativeSessionId - Session that issued the call.
 * @param seq - Session sequence of the call event.
 * @param data - durable event payload.
 * @param budgetBytes - payload byte budget.
 * @returns the call occurrence, or null when the payload is malformed.
 */
function normalizeToolCall(
  nativeSessionId: string,
  seq: number,
  data: unknown,
  budgetBytes: number,
): EvidenceOccurrence | null {
  const payload = recordOf(data)
  if (payload === null) return null
  const nativeCallId = requiredText(payload, 'callId')
  const toolName = requiredText(payload, 'name')
  const argumentsText = payload.arguments
  if (nativeCallId === null || toolName === null || typeof argumentsText !== 'string') return null
  const payloads = retainPayloads('call', argumentsText, null, budgetBytes)
  return buildOccurrence(nativeSessionId, {
    nativeCallId,
    rootCallId: null,
    parentCallId: null,
    subCallId: null,
    callEventSeq: seq,
    resultEventSeq: null,
    occurrenceSeq: seq,
    toolName,
    resultStatus: 'pending',
    errorText: null,
  }, payloads)
}

/**
 * Normalize an outer model-facing tool result.
 *
 * A plain result event does not carry its tool name, so the occurrence leaves
 * {@link EvidenceOccurrence.toolName} empty and classifies it as work; the index
 * fills the name and category from the call occurrence it pairs this with.
 * @param nativeSessionId - Session that issued the call.
 * @param seq - Session sequence of the result event.
 * @param data - durable event payload.
 * @param budgetBytes - payload byte budget.
 * @returns the result occurrence, or null when the payload is malformed.
 */
function normalizeToolResult(
  nativeSessionId: string,
  seq: number,
  data: unknown,
  budgetBytes: number,
): EvidenceOccurrence | null {
  const payload = recordOf(data)
  if (payload === null) return null
  const message = recordOf(payload.message)
  if (message === null) return null
  const nativeCallId = requiredText(message, 'toolCallId')
  if (nativeCallId === null) return null
  const content = readContent(message, 'content')
  if (content.present && content.text === null) return null
  const error = readError(payload)
  if (error.present && error.record === null) return null
  const failure = message.isError === true || error.present
  const payloads = retainPayloads('result', null, content.text, budgetBytes)
  return buildOccurrence(nativeSessionId, {
    nativeCallId,
    rootCallId: null,
    parentCallId: null,
    subCallId: null,
    callEventSeq: null,
    resultEventSeq: seq,
    occurrenceSeq: seq,
    toolName: '',
    resultStatus: failure ? 'failure' : 'success',
    errorText: errorTextOf(error.record),
  }, payloads)
}

/**
 * Normalize the start of a nested PTC tool call.
 * @param nativeSessionId - Session that issued the call.
 * @param seq - Session sequence of the start event.
 * @param data - durable event payload.
 * @param budgetBytes - payload byte budget.
 * @returns the call occurrence, or null when the payload is malformed.
 */
function normalizePtcDispatchStart(
  nativeSessionId: string,
  seq: number,
  data: unknown,
  budgetBytes: number,
): EvidenceOccurrence | null {
  const identity = readPtcCallIdentity(data)
  if (identity === null) return null
  const argumentsPayload = readJsonField(identity.record, 'arguments')
  if (argumentsPayload.present && argumentsPayload.text === null) return null
  const payloads = retainPayloads('call', argumentsPayload.text, null, budgetBytes)
  return buildOccurrence(nativeSessionId, {
    nativeCallId: identity.subCallId,
    rootCallId: identity.rootCallId,
    parentCallId: identity.parentCallId,
    subCallId: identity.subCallId,
    callEventSeq: seq,
    resultEventSeq: null,
    occurrenceSeq: seq,
    toolName: identity.toolName,
    resultStatus: 'pending',
    errorText: null,
  }, payloads)
}

/**
 * Normalize the settle of a nested PTC tool call.
 *
 * A structured error that exposes an abort or cancel outcome (its code names
 * `cancelled`, or its code, name, reason or message mentions abort or cancel)
 * makes the call `cancelled`; every other error outcome is `failure`.
 * @param nativeSessionId - Session that issued the call.
 * @param seq - Session sequence of the settle event.
 * @param data - durable event payload.
 * @param budgetBytes - payload byte budget.
 * @returns the result occurrence, or null when the payload is malformed.
 */
function normalizePtcDispatch(
  nativeSessionId: string,
  seq: number,
  data: unknown,
  budgetBytes: number,
): EvidenceOccurrence | null {
  const identity = readPtcCallIdentity(data)
  if (identity === null) return null
  const isError = identity.record.isError
  if (typeof isError !== 'boolean') return null
  const argumentsPayload = readJsonField(identity.record, 'arguments')
  if (argumentsPayload.present && argumentsPayload.text === null) return null
  const content = readContent(identity.record, 'content')
  if (content.present && content.text === null) return null
  const error = readError(identity.record)
  if (error.present && error.record === null) return null
  const payloads = retainPayloads('result', argumentsPayload.text, content.text, budgetBytes)
  return buildOccurrence(nativeSessionId, {
    nativeCallId: identity.subCallId,
    rootCallId: identity.rootCallId,
    parentCallId: identity.parentCallId,
    subCallId: identity.subCallId,
    callEventSeq: null,
    resultEventSeq: seq,
    occurrenceSeq: seq,
    toolName: identity.toolName,
    resultStatus: isCancellation(error.record) ? 'cancelled' : isError ? 'failure' : 'success',
    errorText: errorTextOf(error.record),
  }, payloads)
}

/**
 * Assemble one occurrence from its proven identity and its retained payloads.
 * @param nativeSessionId - Session that issued the call.
 * @param identity - identity fields the event proved.
 * @param payloads - retained payloads and their metadata.
 * @returns the normalized occurrence.
 */
function buildOccurrence(
  nativeSessionId: string,
  identity: OccurrenceIdentity,
  payloads: RetainedPayloads,
): EvidenceOccurrence {
  return {
    nativeSessionId,
    nativeCallId: identity.nativeCallId,
    rootCallId: identity.rootCallId,
    parentCallId: identity.parentCallId,
    subCallId: identity.subCallId,
    callEventSeq: identity.callEventSeq,
    resultEventSeq: identity.resultEventSeq,
    occurrenceSeq: identity.occurrenceSeq,
    toolName: identity.toolName,
    category: classifyToolCall(identity.toolName),
    argumentsJson: payloads.argumentsJson,
    resultJson: payloads.resultJson,
    errorText: identity.errorText,
    resultStatus: identity.resultStatus,
    completeness: payloads.completeness,
    contentHash: payloads.contentHash,
    bytes: payloads.bytes,
    preview: payloads.preview,
  }
}

/**
 * Retain the payloads of one occurrence inside a UTF-8 byte budget.
 *
 * A result occurrence spends the budget on its result first and then on the
 * arguments, because the result is the payload a settle exists to record; a call
 * occurrence only carries arguments. A payload is retained as a prefix cut on a
 * UTF-8 boundary with {@link TRUNCATION_MARKER} appended. Completeness reports
 * `unavailable` when the occurrence's primary payload (arguments for a call,
 * result for a settle) is absent.
 * @param phase - phase of the occurrence.
 * @param argumentsText - serialized arguments, or null when absent.
 * @param resultText - serialized result, or null when absent.
 * @param budgetBytes - maximum retained UTF-8 bytes.
 * @returns retained payloads, their completeness, hash, byte count and preview.
 */
function retainPayloads(
  phase: 'call' | 'result',
  argumentsText: string | null,
  resultText: string | null,
  budgetBytes: number,
): RetainedPayloads {
  const order = phase === 'result' ? RESULT_PAYLOAD_ORDER : CALL_PAYLOAD_ORDER
  let remaining = budgetLimit(budgetBytes)
  let argumentsJson: string | null = null
  let resultJson: string | null = null
  let truncated = false
  for (const field of order) {
    const text = field === 'result' ? resultText : argumentsText
    if (text === null) continue
    const fitted = fitWithinBudget(text, remaining)
    if (field === 'result') resultJson = fitted.text
    else argumentsJson = fitted.text
    remaining -= fitted.bytes
    truncated = truncated || fitted.truncated
  }
  const primaryPresent = phase === 'result' ? resultText !== null : argumentsText !== null
  return {
    argumentsJson,
    resultJson,
    completeness: primaryPresent ? (truncated ? 'truncated' : 'full') : 'unavailable',
    contentHash: contentHashOf(argumentsJson, resultJson),
    bytes: utf8ByteLength(argumentsJson ?? '') + utf8ByteLength(resultJson ?? ''),
    preview: previewOf(argumentsText),
  }
}

/** One payload retained inside a byte budget. */
interface FittedPayload {
  /** Retained text. */
  readonly text: string
  /** UTF-8 byte length of the retained text. */
  readonly bytes: number
  /** Whether the payload was cut and marked. */
  readonly truncated: boolean
}

/**
 * Retain one payload inside a byte budget, marking a payload that was cut.
 * @param text - UTF-8 text to retain.
 * @param budget - maximum retained bytes.
 * @returns the retained text, its byte length, and whether it was cut.
 */
function fitWithinBudget(text: string, budget: number): FittedPayload {
  const size = utf8ByteLength(text)
  if (size <= budget) return { text, bytes: size, truncated: false }
  const markerBytes = utf8ByteLength(TRUNCATION_MARKER)
  const head = truncateToUtf8Bytes(text, Math.max(0, budget - markerBytes))
  const headBytes = utf8ByteLength(head)
  const tail = truncateToUtf8Bytes(TRUNCATION_MARKER, Math.max(0, budget - headBytes))
  const retained = head + tail
  return { text: retained, bytes: utf8ByteLength(retained), truncated: true }
}

/**
 * Clamp a caller-supplied byte budget to a non-negative integer.
 * @param budgetBytes - requested byte budget.
 * @returns the usable limit; a non-finite budget retains no payload.
 */
function budgetLimit(budgetBytes: number): number {
  if (!Number.isFinite(budgetBytes)) return 0
  return Math.max(0, Math.trunc(budgetBytes))
}

/**
 * Cut one string to a UTF-8 byte budget without splitting a character.
 * @param text - text to cut.
 * @param maxBytes - maximum UTF-8 bytes to keep.
 * @returns the longest leading string whose encoding fits the budget.
 */
function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  let index = 0
  let bytes = 0
  while (index < text.length) {
    const code = text.charCodeAt(index)
    const pair = isHighSurrogate(code) && isLowSurrogate(text.charCodeAt(index + 1))
    const size = utf8CodeUnitSize(code, pair)
    if (bytes + size > maxBytes) break
    bytes += size
    index += pair ? 2 : 1
  }
  return text.slice(0, index)
}

/**
 * UTF-8 byte length of one UTF-16 code unit or the surrogate pair it leads.
 * @param code - UTF-16 code unit.
 * @param pair - whether the following unit completes a surrogate pair.
 * @returns the encoded byte length.
 */
function utf8CodeUnitSize(code: number, pair: boolean): number {
  if (code < 0x80) return 1
  if (code < 0x800) return 2
  return pair ? 4 : 3
}

/**
 * Whether one UTF-16 code unit can open a surrogate pair.
 * @param code - UTF-16 code unit.
 * @returns whether it is a high surrogate.
 */
function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

/**
 * Whether one UTF-16 code unit can close a surrogate pair.
 * @param code - UTF-16 code unit.
 * @returns whether it is a low surrogate.
 */
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

/**
 * Hash the retained payload pair.
 * @param argumentsJson - retained arguments, or null.
 * @param resultJson - retained result, or null.
 * @returns sha256 hex of the pair, or null when neither payload was retained.
 */
function contentHashOf(argumentsJson: string | null, resultJson: string | null): string | null {
  if (argumentsJson === null && resultJson === null) return null
  return sha256Hex(JSON.stringify({ argumentsJson, resultJson }))
}

/**
 * Digest one string with sha256.
 * @param material - text to digest.
 * @returns lowercase hexadecimal digest.
 */
function sha256Hex(material: string): string {
  return createHash('sha256').update(material).digest('hex')
}

/**
 * Render the first characters of the arguments on one line.
 * @param argumentsText - serialized arguments, or null.
 * @returns the bounded single-line preview, or an empty string without arguments.
 */
function previewOf(argumentsText: string | null): string {
  if (argumentsText === null) return ''
  return firstCharacters(argumentsText.replace(/\s+/g, ' ').trim(), PREVIEW_CHARACTERS)
}

/**
 * Take the first characters of a string without splitting a surrogate pair.
 * @param text - source text.
 * @param limit - maximum number of characters.
 * @returns the leading characters.
 */
function firstCharacters(text: string, limit: number): string {
  let index = 0
  let seen = 0
  while (index < text.length && seen < limit) {
    const pair = isHighSurrogate(text.charCodeAt(index)) && isLowSurrogate(text.charCodeAt(index + 1))
    index += pair ? 2 : 1
    seen += 1
  }
  return text.slice(0, index)
}

/**
 * Narrow durable event payload data to a plain JSON object.
 * @param value - unknown payload value.
 * @returns the object view, or null for a non-object or an array.
 */
function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

/**
 * Read one required non-empty string field.
 * @param record - object to read.
 * @param key - field name.
 * @returns the field value, or null when it is not a non-empty string.
 */
function requiredText(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

/**
 * Read one optional string field.
 * @param record - object to read.
 * @param key - field name.
 * @returns the field value, or null when absent or not a string.
 */
function optionalText(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' ? value : null
}

/**
 * Read one optional JSON field of durable event data.
 * @param record - object to read.
 * @param key - field name.
 * @returns whether the field was present and its serialized text.
 */
function readJsonField(record: Record<string, unknown>, key: string): PayloadRead {
  const value = record[key]
  if (value === undefined) return { present: false, text: null }
  return { present: true, text: serializeJson(value) }
}

/**
 * Read one optional model-content array field of durable event data.
 * @param record - object to read.
 * @param key - field name.
 * @returns whether the field was present and its serialized text.
 */
function readContent(record: Record<string, unknown>, key: string): PayloadRead {
  const value = record[key]
  if (value === undefined) return { present: false, text: null }
  if (!Array.isArray(value)) return { present: true, text: null }
  return { present: true, text: serializeJson(value) }
}

/**
 * Read the optional structured failure field of durable event data.
 * @param record - object to read.
 * @returns whether the field was present and its object view.
 */
function readError(record: Record<string, unknown>): ErrorRead {
  const value = record.error
  if (value === undefined) return { present: false, record: null }
  return { present: true, record: recordOf(value) }
}

/**
 * Serialize one JSON value, treating an unserializable value as malformed.
 * @param value - value to serialize.
 * @returns the JSON text, or null when the value is not durable JSON.
 */
function serializeJson(value: unknown): string | null {
  try {
    return JSON.stringify(value) ?? null
  } catch {
    // Cyclic and BigInt payloads cannot be durable session data; they are
    // rejected as malformed instead of reaching the evidence index.
    return null
  }
}

/**
 * Read the tool-facing failure text out of a structured error.
 * @param error - structured error object, or null.
 * @returns `reason`, then `message`, then `code`, then `name`.
 */
function errorTextOf(error: Record<string, unknown> | null): string | null {
  if (error === null) return null
  for (const key of ['reason', 'message', 'code', 'name'] as const) {
    const value = error[key]
    if (typeof value === 'string') return value
  }
  return null
}

/** Text fragments whose presence in a structured error marks cancellation. */
const CANCELLATION_HINTS = ['abort', 'cancel'] as const

/**
 * Whether a structured error describes a cancelled call rather than a failure.
 *
 * The native PTC executor records cancellation as `AbortError` / `ABORTED`, so
 * every textual field of the error can carry the signal.
 * @param error - structured error object, or null.
 * @returns whether the call was cancelled.
 */
function isCancellation(error: Record<string, unknown> | null): boolean {
  if (error === null) return false
  for (const key of ['code', 'name', 'reason', 'message'] as const) {
    const value = optionalText(error, key)
    if (value === null) continue
    const normalized = value.toLowerCase()
    if (CANCELLATION_HINTS.some(hint => normalized.includes(hint))) return true
  }
  return false
}

/**
 * Read the inner identity of one nested PTC dispatch event.
 * @param data - durable event payload.
 * @returns the identity and its payload record, or null when malformed.
 */
function readPtcCallIdentity(data: unknown): PtcCallIdentity | null {
  const record = recordOf(data)
  if (record === null) return null
  const rootCallId = requiredText(record, 'rootCallId')
  const parentCallId = requiredText(record, 'parentCallId')
  const subCallId = requiredText(record, 'subCallId')
  const toolName = requiredText(record, 'name')
  if (rootCallId === null || parentCallId === null || subCallId === null || toolName === null) return null
  return { record, rootCallId, parentCallId, subCallId, toolName }
}

/** The call identity one raw call event proves, before any normalization. */
interface RawCallIdentity {
  readonly nativeCallId: string
  readonly rootCallId: string | null
  readonly parentCallId: string | null
  readonly subCallId: string | null
  /** Tool name the event proves, or null when the payload does not carry one. */
  readonly toolName: string | null
}

/**
 * Read only the identity of one raw call event.
 *
 * The identity is read without normalizing the payload: a call whose arguments
 * cannot be serialized is still a causality contender, because omitting it
 * would let a different call look unique.
 * @param event - durable call event (`tool/call` or `tool/ptc-dispatch-start`).
 * @returns the proven identity, or null when the event proves none.
 */
function rawCallIdentity(event: { readonly type: string; readonly data: unknown }): RawCallIdentity | null {
  if (event.type === 'tool/call') {
    const payload = recordOf(event.data)
    if (payload === null) return null
    const callId = requiredText(payload, 'callId')
    if (callId === null) return null
    return { nativeCallId: callId, rootCallId: null, parentCallId: null, subCallId: null, toolName: requiredText(payload, 'name') }
  }
  if (event.type === 'tool/ptc-dispatch-start') {
    const identity = readPtcCallIdentity(event.data)
    if (identity === null) return null
    return { nativeCallId: identity.subCallId, rootCallId: identity.rootCallId, parentCallId: identity.parentCallId, subCallId: identity.subCallId, toolName: identity.toolName }
  }
  return null
}

/**
 * Resolve the sole proven call sequence of one native turn.
 * @internal
 * @param candidates - call sequences proven to match inside the turn.
 * @returns the single sequence, or null when zero or several calls matched.
 */
export function soleCandidate(candidates: readonly number[]): number | null {
  return candidates.length === 1 ? candidates[0] ?? null : null
}

/**
 * Prove the exact call a result event settles inside its native turn.
 *
 * A result is only attributed when the durable Session log shows exactly one
 * matching call inside the turn that contains it: the walk scans backwards
 * from the result event and stops at the enclosing `turn/start`, so an
 * identity reused across turns never escapes its own turn. A result outside
 * any open turn, one that matches zero calls, or one that matches several is
 * unprovable and returns null; the caller must then record the result as its
 * own unattributed occurrence rather than trusting a binding or a FIFO row.
 * @param events - durable Session events in log order (`session.ownEvents()`).
 * @param result - normalized result occurrence to pair.
 * @returns the unique proven call event sequence, or null when unprovable.
 */
export function causalCallSequence(events: readonly EvidenceEventInput['event'][], result: EvidenceOccurrence): number | null {
  if (result.resultEventSeq === null) return null
  const candidates: number[] = []
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event === undefined || event.seq >= result.resultEventSeq) continue
    // A turn boundary reached while walking back decides containment: the
    // first `turn/start` opens the containing turn, while a `turn/end` (or the
    // start of the log) means the result sits outside every turn.
    if (event.type === 'turn/end') return null
    if (event.type === 'turn/start') return soleCandidate(candidates)
    const identity = rawCallIdentity(event)
    if (identity === null) continue
    if (identity.nativeCallId !== result.nativeCallId) continue
    if (identity.rootCallId !== result.rootCallId || identity.parentCallId !== result.parentCallId || identity.subCallId !== result.subCallId) continue
    if (result.toolName !== '' && identity.toolName !== result.toolName) continue
    candidates.push(event.seq)
  }
  return null
}

/**
 * Whether one value is a valid Session event sequence.
 * @param seq - candidate sequence.
 * @returns whether it is a non-negative integer.
 */
function isSequenceNumber(seq: number): boolean {
  return Number.isInteger(seq) && seq >= 0
}
