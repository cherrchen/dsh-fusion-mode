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
 * @module @dsh-fusion-preset/host/evidence
 */

import type { ContentBlock } from '@deepseek-ai/dsh-llm'
// Type-only: the `tool/ptc-dispatch*` SessionEventMap rows are declared by the
// PTC executor package; importing its declarations keeps this module's event
// vocabulary aligned with the producer (no runtime import).
import type {} from '@deepseek-ai/dsh-tool-registry-ptc'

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

/** Internal evidence entry: public record plus the causal facts used to pair it. */
interface EvidenceEntry {
  /** Exact identity tuple of the nested dispatch. */
  readonly identityKey: string
  /** Current public record. */
  record: PtcToolCallEvidence
  /** Durable sequence of the start event, when one was observed. */
  startSeq?: number
  /** Durable sequence of the settle event, when one was observed. */
  settleSeq?: number
}

/** Internal per-Session bucket: occurrence order, exact identities and still-open calls. */
interface SessionEvidenceBucket {
  /** Every occurrence of this Session, in first-seen order. */
  readonly entries: Map<string, EvidenceEntry>
  /** Occurrence keys by exact root/parent/sub identity tuple. */
  readonly byIdentity: Map<string, Set<string>>
  /** Occurrence keys with a start and without a settle event yet. */
  readonly pending: Set<string>
  /** Next distinct-occurrence discriminator for malformed reused identities. */
  nextCollision: number
}

/** Options of one Session release. */
export interface PtcEvidenceReleaseOptions {
  /**
   * Drop still-pending calls too.
   *
   * Only a terminal Agent/Session disposal or a plugin teardown may set this:
   * after the Context is gone no settle event can arrive, and the durable
   * start event already committed the audit fact. A normal reclamation must
   * refuse while a pending call still owes its result.
   */
  readonly allowPending?: boolean
}

/**
 * The per-host normalized PTC evidence index.
 *
 * Ingest is a pure function of the durable event stream, so a replay or a
 * restart-fed log produces the same records without consulting program output.
 * The index is a derived cache, never the business authority: `tool_evidence`
 * in SQLite is the durable evidence surface, and a released Session can be
 * rebuilt from its trusted native event log.
 *
 * Records are bucketed by Native Session, so a per-Session read costs only that
 * Session's calls. Matched records are reclaimed by releasing a whole Session
 * bucket at a terminal lifecycle boundary (Agent disposal or plugin teardown);
 * an intra-Session release while the Agent is live is not safe, because a late
 * settle event would be indistinguishable from a new call without a second
 * tombstone authority. Pending records are never dropped by a normal release.
 */
export class PtcEvidenceIndex {
  private readonly bySession = new Map<string, SessionEvidenceBucket>()

  /**
   * Ingest one durable session event.
   * @param sessionId - Session the event belongs to.
   * @param event - the durable event.
   * @returns the affected record, or undefined for unrelated events.
   */
  ingest(sessionId: string, event: PtcEvidenceEvent): PtcToolCallEvidence | undefined {
    if (event.type === 'tool/ptc-dispatch-start') {
      const data = event.data as PtcDispatchStartData
      const bucket = this.bucketOf(sessionId)
      const identityKey = identityKeyOf(data)
      const duplicate = this.entriesOfIdentity(bucket, identityKey).find(entry => entry.startSeq === event.seq)
      if (duplicate !== undefined) return duplicate.record

      // A settle can be delivered before its start by live notification replay.
      // Durable sequence still decides causality: only exactly one unmatched
      // later settle may be completed by this late-arriving start. Several such
      // settles are ambiguous and stay unattributed rather than being paired by
      // arrival order.
      const unmatchedSettles = this.entriesOfIdentity(bucket, identityKey).filter(entry => entry.startSeq === undefined && entry.settleSeq !== undefined && entry.settleSeq > event.seq)
      if (unmatchedSettles.length === 1) {
        const entry = unmatchedSettles[0]!
        entry.startSeq = event.seq
        entry.record = {
          ...entry.record,
          arguments: data.arguments,
          startedSeq: event.seq,
        }
        return entry.record
      }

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
      const entry: EvidenceEntry = { identityKey, record, startSeq: event.seq }
      const key = this.addEntry(bucket, entry)
      bucket.pending.add(key)
      return record
    }
    if (event.type === 'tool/ptc-dispatch') {
      const data = event.data as PtcDispatchData
      const bucket = this.bucketOf(sessionId)
      const identityKey = identityKeyOf(data)
      const duplicate = this.entriesOfIdentity(bucket, identityKey).find(entry => entry.settleSeq === event.seq)
      if (duplicate !== undefined) return duplicate.record

      // Reuse of one opaque subCallId across turns or batches is not one call.
      // Pair only when exactly one still-open start of the same full identity
      // precedes this result. A replayed old result is deduplicated above; an
      // ambiguous or startless result becomes its own settled occurrence rather
      // than rewriting a newer call.
      const candidates = this.entriesOfIdentity(bucket, identityKey).filter(entry => entry.startSeq !== undefined && entry.settleSeq === undefined && entry.startSeq <= event.seq)
      const pair = candidates.length === 1 ? candidates[0] : undefined
      const base = pair?.record
      const record: PtcToolCallEvidence = {
        sessionId,
        rootCallId: data.rootCallId,
        parentCallId: data.parentCallId,
        subCallId: data.subCallId,
        toolName: data.name,
        arguments: base?.arguments ?? data.arguments,
        status: data.isError ? 'failure' : 'success',
        startedSeq: base?.startedSeq ?? event.seq,
        settledSeq: event.seq,
        ...data.content === undefined ? {} : { content: data.content },
        ...data.error === undefined ? {} : { errorText: data.error.message ?? data.error.reason ?? data.error.code ?? data.error.name ?? 'tool call failed' },
      }
      if (pair !== undefined) {
        pair.settleSeq = event.seq
        pair.record = record
        bucket.pending.delete(this.keyOfEntry(bucket, pair))
        return record
      }
      const entry: EvidenceEntry = { identityKey, record, settleSeq: event.seq }
      this.addEntry(bucket, entry)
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
    const bucket = this.bySession.get(sessionId)
    return bucket === undefined ? [] : [...bucket.entries.values()].map(entry => entry.record)
  }

  /**
   * Whether this index currently holds a bucket for one Session.
   * @param sessionId - Session to test.
   * @returns true for an indexed Session, including an empty rebuilt bucket.
   */
  hasSession(sessionId: string): boolean {
    return this.bySession.has(sessionId)
  }

  /**
   * Release one Session's bucket.
   *
   * Refuses while a call is still pending unless the caller proves the terminal
   * boundary ({@link PtcEvidenceReleaseOptions.allowPending}). A released
   * Session can be rebuilt from its trusted durable event stream through
   * {@link rehydrate}.
   * @param sessionId - Session to release.
   * @param options - pending-call policy of a terminal release.
   * @returns true when a bucket was released.
   */
  releaseSession(sessionId: string, options: PtcEvidenceReleaseOptions = {}): boolean {
    const bucket = this.bySession.get(sessionId)
    if (bucket === undefined) return false
    if (bucket.pending.size > 0 && options.allowPending !== true) return false
    return this.bySession.delete(sessionId)
  }

  /**
   * Rebuild one Session's bucket from trusted durable events.
   *
   * The existing bucket is replaced, so a replay is idempotent. Only the PTC
   * dispatch events participate; unrelated events are ignored exactly like
   * {@link ingest}.
   * @param sessionId - Session to rebuild.
   * @param events - trusted native Session events in durable order.
   * @returns the rebuilt records in arrival order.
   */
  rehydrate(sessionId: string, events: readonly PtcEvidenceEvent[]): readonly PtcToolCallEvidence[] {
    this.bySession.delete(sessionId)
    for (const event of events) this.ingest(sessionId, event)
    // An empty trusted log still establishes the scope, so a later read does
    // not repeatedly scan the Session for a bucket that will never exist.
    this.bucketOf(sessionId)
    return this.records(sessionId)
  }

  /** Drop every bucket. Used by plugin teardown: no lifecycle outlives it. */
  clear(): void {
    this.bySession.clear()
  }

  /** Number of indexed calls across every Session. */
  get size(): number {
    let total = 0
    for (const bucket of this.bySession.values()) total += bucket.entries.size
    return total
  }

  /** Number of Sessions currently holding a bucket. */
  sessionCount(): number {
    return this.bySession.size
  }

  /**
   * Count still-open calls.
   * @param sessionId - one Session, or every Session when omitted.
   * @returns the pending-call count.
   */
  pendingCount(sessionId?: string): number {
    if (sessionId !== undefined) return this.bySession.get(sessionId)?.pending.size ?? 0
    let total = 0
    for (const bucket of this.bySession.values()) total += bucket.pending.size
    return total
  }

  /** Read or create one Session bucket. */
  private bucketOf(sessionId: string): SessionEvidenceBucket {
    const existing = this.bySession.get(sessionId)
    if (existing !== undefined) return existing
    const bucket: SessionEvidenceBucket = { entries: new Map(), byIdentity: new Map(), pending: new Set(), nextCollision: 0 }
    this.bySession.set(sessionId, bucket)
    return bucket
  }

  /** Add one occurrence and index it under its exact identity tuple. */
  private addEntry(bucket: SessionEvidenceBucket, entry: EvidenceEntry): string {
    const key = 'occurrence-' + String(bucket.nextCollision++)
    bucket.entries.set(key, entry)
    const keys = bucket.byIdentity.get(entry.identityKey) ?? new Set<string>()
    keys.add(key)
    bucket.byIdentity.set(entry.identityKey, keys)
    return key
  }

  /** Find the internal key of one entry by identity; the entry object is unique in its bucket. */
  private keyOfEntry(bucket: SessionEvidenceBucket, wanted: EvidenceEntry): string {
    for (const key of bucket.byIdentity.get(wanted.identityKey) ?? []) {
      if (bucket.entries.get(key) === wanted) return key
    }
    throw new Error('internal evidence occurrence index is inconsistent')
  }

  /** Read every occurrence carrying one exact identity tuple. */
  private entriesOfIdentity(bucket: SessionEvidenceBucket, identityKey: string): EvidenceEntry[] {
    return presentEntries(bucket.byIdentity.get(identityKey) ?? [], bucket.entries)
  }
}

/**
 * Resolve indexed occurrence keys to the entries still present in one bucket.
 *
 * The by-identity index and the entry store share one bucket lifetime; a key
 * whose entry is already gone contributes no phantom row.
 * @internal
 * @param keys - occurrence keys indexed under one identity tuple.
 * @param entries - the bucket's entry store.
 * @returns the present entries, in index order.
 */
export function presentEntries<T>(keys: Iterable<string>, entries: ReadonlyMap<string, T>): T[] {
  const present: T[] = []
  for (const key of keys) {
    const entry = entries.get(key)
    if (entry !== undefined) present.push(entry)
  }
  return present
}

/** Unambiguous lookup key of the producer's full root/parent/sub identity tuple. */
function identityKeyOf(data: PtcDispatchStartData): string {
  return JSON.stringify([data.rootCallId, data.parentCallId, data.subCallId])
}
