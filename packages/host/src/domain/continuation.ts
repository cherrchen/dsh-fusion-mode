/**
 * Fresh / Continue strategy resolution.
 *
 * A requested `continue` is only honoured for material that is in this domain,
 * currently valid and not expired. Every other outcome is classified explicitly:
 * a confirmed in-domain miss, an expired or superseded version falls back to
 * `fresh` (and records why), a not-yet-published candidate stays `pending`, and
 * a foreign, revoked or unprovable reference is refused. Collapsing these cases
 * would let a permission problem masquerade as a missing file, or let a revoked
 * material be re-injected through a fallback.
 *
 * @module @dsh-fusion-preset/host/domain/continuation
 */

import {
  utf8ByteLength,
  type ContinuationFallbackReason,
  type ContinuationRecord,
  type FusionActivationStrategy,
} from '@dsh-fusion-preset/contracts'
import { FusionModeError } from '../errors.ts'
import { authorizeRef, classifyMiss, type ReferenceScope } from './references.ts'

/** One resolved activation strategy. */
export interface ContinuationResolution {
  /** Strategy the caller asked for. */
  readonly requested: FusionActivationStrategy
  /** Strategy that takes effect. */
  readonly effective: FusionActivationStrategy
  /** Why the effective strategy differs from the request. */
  readonly fallbackReason: ContinuationFallbackReason | null
  /** Redacted reason retained for audit when the fallback is not one of the typed ones. */
  readonly detail: string | null
  /** Material to inject, when the effective strategy is `continue`. */
  readonly continuation: ContinuationRecord | null
}

/** Input of one strategy resolution. */
export interface ContinuationResolutionRequest {
  /** Strategy the caller asked for. */
  readonly requested: 'fresh' | 'continue'
  /** Reference supplied with `continue`. */
  readonly ref: string | undefined
  /** Current domain scope. */
  readonly scope: ReferenceScope
  /** Scoped read of one continuation of this domain. */
  readonly read: (rawId: string) => ContinuationRecord | undefined
  /** Trusted host clock. */
  readonly now: () => Date
}

/**
 * Resolve the strategy of one delegation against the durable continuation store.
 * @param request - requested strategy, reference, scope, reader and clock.
 * @returns the effective strategy and the material to inject.
 * @throws {FusionModeError} `INVALID_ARGUMENT` when `continue` carries no usable reference.
 * @throws {FusionModeError} `CONTINUATION_PENDING` when the named version was never published.
 * @throws {FusionModeError} `NOT_AUTHORIZED` for a foreign, revoked or unprovable reference.
 */
export function resolveContinuationStrategy(request: ContinuationResolutionRequest): ContinuationResolution {
  if (request.requested === 'fresh') {
    if (request.ref !== undefined && request.ref.length > 0) {
      throw new FusionModeError('INVALID_ARGUMENT', 'strategy "fresh" must not carry a continuation reference')
    }
    return { requested: 'fresh', effective: 'fresh', fallbackReason: null, detail: null, continuation: null }
  }
  if (request.ref === undefined || request.ref.length === 0) {
    throw new FusionModeError('INVALID_ARGUMENT', 'strategy "continue" requires a continuation reference')
  }
  const authorized = authorizeRef(request.ref, 'cont', request.scope)
  const continuation = request.read(authorized.rawId)
  if (continuation === undefined) {
    if (classifyMiss(authorized, request.ref) === 'missing') return fallback('missing', 'the referenced continuation does not exist in this collaboration domain')
    throw new FusionModeError('NOT_AUTHORIZED', 'the reference ' + request.ref + ' cannot be proven to belong to this collaboration domain')
  }
  if (continuation.state === 'candidate') {
    throw new FusionModeError('CONTINUATION_PENDING', 'the referenced continuation has not been published yet')
  }
  if (continuation.state === 'revoked') {
    throw new FusionModeError('NOT_AUTHORIZED', 'the referenced continuation was revoked; a fallback must not re-admit it')
  }
  if (continuation.state === 'superseded') return fallback('superseded', 'a newer version of this batch continuation replaced it')
  if (continuation.state === 'expired' || isExpired(continuation, request.now)) return fallback('expired', 'the continuation expired')
  if (continuation.state !== 'valid') return fallback('invalid', 'the continuation is ' + continuation.state)
  if (continuation.integrity === 'unavailable') {
    return fallback('missing', 'the stored continuation body is no longer available')
  }
  return { requested: 'continue', effective: 'continue', fallbackReason: null, detail: null, continuation }
}

/**
 * Whether one continuation is past its recorded expiry.
 * @param continuation - continuation record.
 * @param now - trusted host clock.
 * @returns whether the material must not be injected.
 */
export function isExpired(continuation: ContinuationRecord, now: () => Date): boolean {
  if (continuation.expiresAt === null) return false
  const expires = Date.parse(continuation.expiresAt)
  if (Number.isNaN(expires)) return true
  return expires <= now().getTime()
}

/**
 * Measure the retained material of one continuation.
 * @param continuation - continuation record.
 * @returns the UTF-8 byte length of its prompt.
 */
export function continuationBytes(continuation: ContinuationRecord): number {
  return utf8ByteLength(continuation.prompt)
}

/** Build one typed fallback result. */
function fallback(reason: ContinuationFallbackReason, detail: string): ContinuationResolution {
  return { requested: 'continue', effective: 'fresh', fallbackReason: reason, detail, continuation: null }
}
