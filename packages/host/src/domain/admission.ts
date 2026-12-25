/**
 * The one execution-admission predicate every Fusion entry shares.
 *
 * Fusion execution authority is an intersection of facts that live in different
 * places: the trusted native Session header (which role the host created), the
 * durable SQLite domain (owner, epoch, phase, role binding), and process-local
 * revocation state (a withdrawn turn, a frozen domain, a teardown fence). Each
 * entry point used to re-derive a slightly different subset of them, which is
 * how a Fusion Lead whose first durable binding write failed could look like an
 * ordinary unbound Session and keep its tools.
 *
 * This module owns exactly that decision and nothing else: it never writes, never
 * calls the native side, and never infers a role from model text. Callers supply
 * the facts; the predicate returns one refusal reason or `undefined`.
 *
 * @module @dsh-fusion-preset/host/domain/admission
 */

import { FUSION_MODE_ID, FUSION_SIDEKICK_MODE_ID } from '@dsh-fusion-preset/contracts'

/** Whether a native preset string names a Fusion role. */
export function isFusionPreset(preset: string | undefined): boolean {
  return preset === FUSION_MODE_ID || preset === FUSION_SIDEKICK_MODE_ID
}

/** Process-local revocation state of one Session. */
export interface LocalRevocation {
  /** The current turn already handed off; the host withdrew its authority. */
  readonly turnWithdrawn: boolean
  /** The domain froze because an unknown native effect could not be persisted. */
  readonly domainFrozen: boolean
  /** The owning plugin scope is unloading; no new execution may be admitted. */
  readonly tearingDown: boolean
}

/** Durable authority facts of one Session, as the coordinator reports them. */
export interface DurableAdmission {
  /** Whether a durable role binding exists for this native Session. */
  readonly bound: boolean
  /** The coordinator's own decision, when a binding exists. */
  readonly decision: { readonly allowed: boolean; readonly reason?: string } | undefined
}

/** Facts the admission predicate needs. */
export interface FusionAdmissionRequest {
  /** Native Session header preset recorded by the trusted host. */
  readonly preset: string | undefined
  /** Whether the collaboration database is served by this process. */
  readonly storageAvailable: boolean
  /** Process-local revocation state. */
  readonly local: LocalRevocation
  /** Durable authority facts. */
  readonly durable: DurableAdmission
}

/** The refusal used when a bound Session cannot be evaluated. */
const NO_DECISION = 'this Session may not execute a business tool'

/**
 * Decide whether one native Session may run a Fusion business tool now.
 *
 * The order is deliberate. Process-local revocation is checked first because it
 * is the newest, strongest fact: a teardown or a durability failure must close
 * admission before any asynchronous cancellation finishes. Then storage
 * availability, because without it no durable fact can be trusted. Only then the
 * durable role identity, and finally the coordinator's own generation decision.
 * @param request - trusted header, local revocation and durable authority facts.
 * @returns one refusal reason, or `undefined` when the call may proceed.
 */
export function fusionExecutionDenial(request: FusionAdmissionRequest): string | undefined {
  if (request.local.turnWithdrawn) {
    return 'this turn already handed off; the host withdrew its execution authority'
  }
  if (request.local.domainFrozen) {
    return 'an unknown native effect could not be persisted for this collaboration domain; it is frozen until the host is restarted'
  }
  if (request.local.tearingDown) {
    return 'the Fusion plugin is unloading; execution authority was withdrawn'
  }
  if (!request.storageAvailable) {
    // The database never opened: no Fusion role can have a durable identity, so
    // both Fusion presets are refused while an ordinary Session keeps its
    // native path.
    return isFusionPreset(request.preset)
      ? 'the Fusion collaboration state database is unavailable; business operations are disabled'
      : undefined
  }
  if (!request.durable.bound) {
    // The database opened but this Session has no durable role identity. For a
    // trusted Fusion preset that is a fail-closed condition, never an ordinary
    // unbound Session: the Host cannot fence, revoke or recover a role it never
    // recorded. This covers a first binding write that failed and any Agent
    // carrying a Fusion preset that the delegation path never claimed.
    if (request.preset === FUSION_SIDEKICK_MODE_ID) {
      return 'this Sidekick Session has no durable activation binding'
    }
    if (request.preset === FUSION_MODE_ID) {
      return 'this Fusion Session has no durable role binding; the host never established its execution authority'
    }
    return undefined
  }
  if (request.durable.decision === undefined) return NO_DECISION
  return request.durable.decision.allowed ? undefined : request.durable.decision.reason ?? NO_DECISION
}
