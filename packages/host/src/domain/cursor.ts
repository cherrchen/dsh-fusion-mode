/**
 * Opaque keyset pagination cursors.
 *
 * A cursor binds the scope tag, a fingerprint of the normalized query and the
 * ordering semantics of the page it came from. A cursor from another domain, a
 * cursor of a different query, and a corrupted cursor are all refused, so a
 * model cannot use one to enumerate a view it did not request.
 *
 * @module @dsh-fusion-preset/host/domain/cursor
 */

import { createHash } from 'node:crypto'

/** Position of one keyset page. */
export interface CursorPosition {
  /** Ordering key of the last returned row. */
  readonly primary: number
  /** Tie-break identity of the last returned row. */
  readonly secondary: string
}

/** One decoded cursor. */
export interface CursorPayload {
  /** Scope the cursor was minted in. */
  readonly scopeTag: string
  /** Fingerprint of the query the cursor belongs to. */
  readonly filter: string
  /** Ordering semantics identifier. */
  readonly order: string
  /** Keyset position. */
  readonly position: CursorPosition
}

/**
 * Derive the fingerprint of one normalized filter set.
 * @param parts - filter values, already normalized, in a caller-fixed order.
 * @returns a stable digest.
 */
export function filterFingerprint(parts: readonly (string | number | null | undefined)[]): string {
  return createHash('sha256').update(parts.map(part => part === undefined || part === null ? '' : String(part)).join('\u0000')).digest('hex').slice(0, 16)
}

/**
 * Encode one cursor into a self-checking opaque token.
 * @param payload - cursor payload.
 * @returns a URL-safe token.
 */
export function encodeCursor(payload: CursorPayload): string {
  const body = JSON.stringify({ s: payload.scopeTag, f: payload.filter, o: payload.order, p: [payload.position.primary, payload.position.secondary] })
  const checksum = createHash('sha256').update(body).digest('hex').slice(0, 16)
  return Buffer.from(body, 'utf8').toString('base64url') + '.' + checksum
}

/**
 * Decode one opaque cursor token.
 * @param token - token returned by a previous page.
 * @returns the payload, or null when the token is malformed or was altered.
 */
export function decodeCursor(token: string): CursorPayload | null {
  const separator = token.lastIndexOf('.')
  if (separator <= 0) return null
  const encoded = token.slice(0, separator)
  const checksum = token.slice(separator + 1)
  let body: string
  try {
    body = Buffer.from(encoded, 'base64url').toString('utf8')
  } catch {
    return null
  }
  if (createHash('sha256').update(body).digest('hex').slice(0, 16) !== checksum) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const record = parsed as { s?: unknown; f?: unknown; o?: unknown; p?: unknown }
  if (typeof record.s !== 'string' || typeof record.f !== 'string' || typeof record.o !== 'string') return null
  if (!Array.isArray(record.p) || record.p.length !== 2) return null
  const primary = record.p[0]
  const secondary = record.p[1]
  if (typeof primary !== 'number' || !Number.isFinite(primary)) return null
  if (typeof secondary !== 'string') return null
  return { scopeTag: record.s, filter: record.f, order: record.o, position: { primary, secondary } }
}
