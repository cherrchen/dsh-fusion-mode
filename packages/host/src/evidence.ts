/**
 * The PTC raw-tool evidence seam (M1-D).
 *
 * The PTC executor logs every nested tool call as its own session event
 * (`tool/ptc-dispatch-start` then `tool/ptc-dispatch`), paired by the opaque
 * `subCallId` and correlated with the outer `run_code` call by
 * `rootCallId`. That is the only durable representation of what a program
 * actually did, and it is deliberately NOT the outer `run_code` output: the
 * program may return a value that says nothing about an inner failure it
 * caught.
 *
 * This index normalizes those events into paired records. M4 builds the full
 * evidence index, retention and query surface on top of the same vocabulary;
 * M1 fixes the pairing rules and proves the events carry arguments, results,
 * errors and stable identities.
 *
 * @module @dsh-fusion-mode/host/evidence
 */

import type { ContentBlock } from '@deepseek-ai/dsh-llm'
// Type-only: the `tool/ptc-dispatch*` SessionEventMap rows are declared by the
// PTC executor package; importing its declarations keeps this module's event
// vocabulary aligned with the producer (no runtime import).
import type {} from '@deepseek-ai/dsh-tool-executor-ptc'

/** Lifecycle of one nested PTC tool call. */
export type PtcEvidenceStatus = 'pending' | 'success' | 'failure'

/** One nested tool call inside a `run_code` program, paired with its result. */
export interface PtcToolCallEvidence {
  /** Session that owns the call. */
  readonly sessionId: string
  /** Root `run_code` call identity the program belongs to. */
  readonly rootCallId: string
  /** Parent call identity the executor recorded. */
  readonly parentCallId: string
  /** Opaque nested call identity (`<parent>:ptc:<n>`); correlate by equality only. */
  readonly subCallId: string
  /** Native tool name invoked inside the program. */
  readonly toolName: string
  /** Arguments the program supplied, as recorded on the start event. */
  readonly arguments: unknown
  /** Current status. */
  readonly status: PtcEvidenceStatus
  /** Rendered model-facing content, once settled. */
  readonly content?: readonly ContentBlock[]
  /** Structured failure identity, once settled as a failure. */
  readonly errorText?: string
  /** Session sequence of the start event. */
  readonly startedSeq: number
  /** Session sequence of the settle event. */
  readonly settledSeq?: number
}

/** The start-event payload the PTC executor appends. */
interface PtcDispatchStartData {
  readonly rootCallId: string
  readonly parentCallId: string
  readonly subCallId: string
  readonly name: string
  readonly arguments?: unknown
}

/** The settle-event payload the PTC executor appends. */
interface PtcDispatchData extends PtcDispatchStartData {
  readonly isError: boolean
  readonly content?: readonly ContentBlock[]
  readonly error?: { readonly name?: string; readonly code?: string; readonly message?: string; readonly reason?: string }
}

/** The minimum durable-event shape this index consumes. */
export interface PtcEvidenceEvent {
  /** Durable event discriminator. */
  readonly type: string
  /** Session sequence of the event. */
  readonly seq: number
  /** Event payload. */
  readonly data: unknown
}

/** Key one nested call by Session and opaque identity. */
function keyOf(sessionId: string, subCallId: string): string {
  return `${sessionId}\u0000${subCallId}`
}

/**
 * The per-host normalized PTC evidence index.
 *
 * Ingest is a pure function of the durable event stream, so a replay or a
 * restart-fed log produces the same records without consulting program output.
 */
export class PtcEvidenceIndex {
  private readonly bySubCall = new Map<string, PtcToolCallEvidence>()

  /**
   * Ingest one durable session event.
   * @param sessionId - Session the event belongs to.
   * @param event - the durable event.
   * @returns the affected record, or undefined for unrelated events.
   */
  ingest(sessionId: string, event: PtcEvidenceEvent): PtcToolCallEvidence | undefined {
    if (event.type === 'tool/ptc-dispatch-start') {
      const data = event.data as PtcDispatchStartData
      const record: PtcToolCallEvidence = {
        sessionId,
        rootCallId: data.rootCallId,
        parentCallId: data.parentCallId,
        subCallId: data.subCallId,
        toolName: data.name,
        arguments: data.arguments,
        status: 'pending',
        startedSeq: event.seq,
      }
      this.bySubCall.set(keyOf(sessionId, data.subCallId), record)
      return record
    }
    if (event.type === 'tool/ptc-dispatch') {
      const data = event.data as PtcDispatchData
      const key = keyOf(sessionId, data.subCallId)
      const previous = this.bySubCall.get(key)
      const record: PtcToolCallEvidence = {
        sessionId,
        rootCallId: data.rootCallId,
        parentCallId: data.parentCallId,
        subCallId: data.subCallId,
        toolName: data.name,
        arguments: previous?.arguments ?? data.arguments,
        status: data.isError ? 'failure' : 'success',
        startedSeq: previous?.startedSeq ?? event.seq,
        settledSeq: event.seq,
        ...data.content === undefined ? {} : { content: data.content },
        ...data.error === undefined ? {} : { errorText: data.error.message ?? data.error.reason ?? data.error.code ?? data.error.name ?? 'tool call failed' },
      }
      this.bySubCall.set(key, record)
      return record
    }
    return undefined
  }

  /**
   * List one Session's evidence in arrival order.
   * @param sessionId - Session to read.
   * @returns paired records; a call without its settle event stays `pending`.
   */
  records(sessionId: string): readonly PtcToolCallEvidence[] {
    return [...this.bySubCall.values()].filter(record => record.sessionId === sessionId)
  }

  /** Number of indexed calls across every Session. */
  get size(): number {
    return this.bySubCall.size
  }
}