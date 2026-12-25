/**
 * Deterministic activation initialization contracts.
 *
 * A successor Sidekick receives exactly the material its activation snapshot
 * names — no more. The snapshot is durable so the strategy that actually took
 * effect, the continuation version that was used and the repair supplements
 * that were assembled can be audited after the fact, and so a start that no
 * longer matches its snapshot can refuse to run instead of injecting stale
 * material.
 *
 * @module @dsh-fusion-preset/contracts/context
 */

import type { ActivationContextRecord, ActivationStrategy } from './domain.ts'
import type { ContinuationFallbackReason } from './continuation.ts'

/** One deterministic prompt section assembled for an activation. */
export interface ContextSection {
  /** Stable section identity, used for tests and audit. */
  readonly id: string
  /** Human-readable heading rendered before the body. */
  readonly title: string
  /** Section body. */
  readonly text: string
  /** UTF-8 byte length of the body. */
  readonly bytes: number
}

/** Budget accounting of one assembled activation context. */
export interface ContextBudgetUsage {
  /** Retained continuation bytes. */
  readonly continuationBytes: number
  /** Retained repair-supplement bytes. */
  readonly repairBytes: number
  /** Total retained material bytes. */
  readonly totalBytes: number
}

/** The durable initialization snapshot of one activation. */
export interface ActivationContextSnapshot {
  /** Snapshot identity. */
  readonly contextId: string
  /** Owning domain. */
  readonly leadSessionId: string
  /** Activation the snapshot initializes. */
  readonly activationId: string
  /** Strategy the Lead requested. */
  readonly requestedStrategy: ActivationStrategy
  /** Strategy that actually took effect. */
  readonly effectiveStrategy: ActivationStrategy
  /** Why the effective strategy differs from the requested one, when it does. */
  readonly fallbackReason: ContinuationFallbackReason | null
  /** Continuation identity injected, when any. */
  readonly continuationId: string | null
  /** Continuation version injected, when any. */
  readonly continuationVersion: number | null
  /** Repair supplements assembled, oldest first. */
  readonly repairIds: readonly string[]
  /** Hash over the exact assembled material. */
  readonly contentHash: string
  /** Budget accounting of the material. */
  readonly budget: ContextBudgetUsage
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** The assembled initialization material of one activation. */
export interface AssembledActivationContext {
  /** Durable snapshot record to persist with the activation. */
  readonly record: ActivationContextRecord
  /** Model-facing projection of that record. */
  readonly snapshot: ActivationContextSnapshot
  /** Sections in render order. */
  readonly sections: readonly ContextSection[]
}
