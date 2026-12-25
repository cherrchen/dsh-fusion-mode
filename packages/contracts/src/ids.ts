/**
 * Branded identity types shared by the host and client halves.
 *
 * Opaque identities are branded so a Session id can never be passed where a
 * Handoff id is expected, and vice versa. The brand is a compile-time marker:
 * {@link brandAs} is the only constructor and performs no runtime work.
 *
 * @module @dsh-fusion-preset/contracts/ids
 */

declare const brandSymbol: unique symbol

/** A string carrying one nominal identity brand. */
export type Branded<K extends string> = string & { readonly [brandSymbol]: K }

/** Identity of the user-visible Lead Session; it is also the collaboration domain key. */
export type LeadSessionId = Branded<'LeadSessionId'>

/** Identity of one native DSH Session (Lead or Sidekick). */
export type NativeSessionId = Branded<'NativeSessionId'>

/** Identity of one user task (one business turn, including steering). */
export type UserTaskId = Branded<'UserTaskId'>

/** Identity of one batch (the control-handoff unit). */
export type BatchId = Branded<'BatchId'>

/** Identity of one global-plan task. */
export type PlanTaskId = Branded<'PlanTaskId'>

/** Identity of one durable handoff intent. */
export type HandoffId = Branded<'HandoffId'>

/** Identity of one durable Sidekick activation intent. */
export type ActivationId = Branded<'ActivationId'>

/** Identity of one native effect journal entry. */
export type EffectId = Branded<'EffectId'>

/** Identity of one communication-pool record. */
export type CommunicationId = Branded<'CommunicationId'>

/** Identity of one continuation snapshot. */
export type ContinuationId = Branded<'ContinuationId'>

/** Stable identity of one real native operation occurrence. */
export type OperationKey = Branded<'OperationKey'>

/**
 * Brand a string as one opaque identity.
 * @param value - the raw identity string.
 * @returns the same string carrying the requested brand.
 */
export function brandAs<K extends string>(value: string): Branded<K> {
  return value as Branded<K>
}

/**
 * Brand a raw Session id as a Lead Session identity.
 * @param value - raw native Session id.
 * @returns the branded Lead Session id.
 */
export const leadSessionIdOf = (value: string): LeadSessionId => brandAs<'LeadSessionId'>(value)

/**
 * Brand a raw Session id as a native Session identity.
 * @param value - raw native Session id.
 * @returns the branded native Session id.
 */
export const nativeSessionIdOf = (value: string): NativeSessionId => brandAs<'NativeSessionId'>(value)
