/**
 * Stable identity derivation for idempotent native operations.
 *
 * A real native operation occurrence is identified by the trusted Lead Session,
 * the source native Session, the native root call and the nested call identity
 * the PTC executor assigned. Using only a global root call id would let two
 * domains that happen to reuse one collide; using a random id would make a
 * duplicate submission create a second intent.
 *
 * @module @dsh-fusion-preset/host/domain/identity
 */

import { createHash } from 'node:crypto'
import type { OperationKey } from '@dsh-fusion-preset/contracts'
import { brandAs } from '@dsh-fusion-preset/contracts'

/** The trusted parts of one nested native tool invocation. */
export interface OperationIdentity {
  /** Operation family (`communicate`, `handoff`). */
  readonly kind: string
  /** Lead Session of the collaboration domain. */
  readonly leadSessionId: string
  /** Native Session that performed the call. */
  readonly sourceSessionId: string
  /** Root model-requested call owning the execution tree. */
  readonly rootCallId: string
  /** Native call identity; inside PTC this is the opaque `subCallId`. */
  readonly callId: string
}

/**
 * Derive the stable operation key of one real native invocation.
 * @param identity - trusted call identity.
 * @returns a hex digest usable as a unique operation key.
 */
export function deriveOperationKey(identity: OperationIdentity): OperationKey {
  const material = [identity.kind, identity.leadSessionId, identity.sourceSessionId, identity.rootCallId, identity.callId].join('\u0000')
  return brandAs<'OperationKey'>(createHash('sha256').update(material).digest('hex'))
}

/**
 * Derive a stable key for one native effect of an operation.
 * @param operationKey - key of the operation that requires the effect.
 * @param effectType - effect kind.
 * @returns a hex digest unique per operation/effect pair.
 */
export function deriveEffectKey(operationKey: string, effectType: string): string {
  return createHash('sha256').update(`${operationKey}\u0000effect\u0000${effectType}`).digest('hex')
}

/**
 * Hash the model-supplied payload of one handoff or communication so a repeat
 * of the same operation can be recognized as either identical or conflicting.
 * @param payload - the payload to hash; key order is fixed by the caller.
 * @returns a hex digest.
 */
export function hashPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}
