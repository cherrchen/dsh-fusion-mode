/**
 * The M1 collaboration domain: process-local, per-Lead-Session state that the
 * Fusion Mode tools and native integrations share.
 *
 * M1 exists to pin down the native interfaces, not to ship the durable domain
 * model: records here are append-only in memory and every method takes an
 * explicitly resolved domain, never a global "latest" lookup. M2 replaces the
 * storage with the transactional SQLite repository behind the same call sites;
 * the important contract this file fixes is that identity is handed IN by the
 * host (the tool row's configured role and the caller Agent's own Session) and
 * never read from model arguments or global state.
 *
 * @module @dsh-fusion-mode/host/coordinator
 */

import { randomUUID } from 'node:crypto'
import type {
  ActivationBinding,
} from './coordinator-types.ts'
import type {
  CollabCommunicateInput,
  CollabHandoffInput,
  CollabHandoffKind,
  FusionActivationStrategy,
  FusionRole,
} from '@dsh-fusion-mode/contracts'

/** One record written by `collab_communicate`, scoped to one Lead Session. */
export interface CommunicationRecord {
  /** Stable reference (`comm_<uuid>`). */
  readonly recordId: string
  /** Lead Session owning this record. */
  readonly leadSessionId: string
  /** Authoring role. */
  readonly role: FusionRole
  /** Authoring native Session. */
  readonly sessionId: string
  /** Monotonic per-domain sequence. */
  readonly seq: number
  /** Retained content. */
  readonly content: string
  /** Retained labels. */
  readonly tags: readonly string[]
  /** UTC ISO creation time. */
  readonly createdAt: string
}

/** Lifecycle of one handoff intent. */
export type HandoffState = 'prepared' | 'committed' | 'rejected'

/** One handoff intent recorded in the domain. */
export interface HandoffRecord {
  /** Stable identity (`handoff_<uuid>`). */
  readonly handoffId: string
  /** Lead Session owning the intent. */
  readonly leadSessionId: string
  /** Handing-off Session. */
  readonly sourceSessionId: string
  /** Handing-off role. */
  readonly sourceRole: FusionRole
  /** Requested kind. */
  readonly kind: CollabHandoffKind
  /** Human-readable instruction or result summary. */
  readonly message: string
  /** Selected communication records. */
  readonly communicationRefs: readonly string[]
  /** Current lifecycle state. */
  readonly state: HandoffState
  /** UTC ISO creation time. */
  readonly createdAt: string
  /** Delegated activation prepared by this handoff, when the kind delegates. */
  readonly activation?: ActivationBinding
}

/** A stopped collaboration domain: the user's Stop latch. */
export interface StopRecord {
  /** Lead Session the latch belongs to. */
  readonly leadSessionId: string
  /** UTC ISO time the latch was set. */
  readonly stoppedAt: string
  /** Why the domain stopped; retained for audit. */
  readonly reason: string
}

/** The host-visible minimum view of one domain. */
export interface DomainSnapshot {
  /** Lead Session identity. */
  readonly leadSessionId: string
  /** Whether the Stop latch is set. */
  readonly stopRequested: boolean
  /** Activation bindings created for this domain in creation order. */
  readonly activations: readonly ActivationBinding[]
  /** Handoff intents in creation order. */
  readonly handoffs: readonly HandoffRecord[]
  /** Communication records in creation order. */
  readonly communications: readonly CommunicationRecord[]
}

/** Collaborating Session identity resolved by the host, never by the model. */
export interface DomainActor {
  /** Lead Session of the collaboration domain. */
  readonly leadSessionId: string
  /** Native Session performing the call. */
  readonly sessionId: string
  /** Trusted role of that Session. */
  readonly role: FusionRole
}

/** Inputs the host supplies when reserving a Sidekick activation. */
export interface PrepareActivationInput {
  /** Lead Session the child belongs to. */
  readonly leadSessionId: string
  /** Source Session that requested the delegation. */
  readonly sourceSessionId: string
  /** Strategy chosen by the delegation. */
  readonly strategy: FusionActivationStrategy
  /** Optional continuation material. */
  readonly continuation?: string
  /** Optional task identifier. */
  readonly taskId?: string
  /** Model route the child must run under. */
  readonly route: ActivationBinding['route']
}

/** Options for the in-memory domain store. */
export interface FusionCoordinatorOptions {
  /** Clock override for tests. */
  readonly now?: () => Date
  /** Session-id generator override for tests. */
  readonly nextSessionId?: () => string
}

/**
 * The M1 collaboration store.
 *
 * Every collection is keyed by the Lead Session the host resolved, so two roots
 * that share a workspace can never observe each other's records.
 */
export class FusionCoordinator {
  private readonly domains = new Map<string, {
    activations: ActivationBinding[]
    activationBySession: Map<string, ActivationBinding>
    communications: CommunicationRecord[]
    handoffs: HandoffRecord[]
    stop?: StopRecord
  }>()

  private readonly revoked = new Set<string>()

  private readonly now: () => Date
  private readonly nextSessionId: () => string

  constructor(options: FusionCoordinatorOptions = {}) {
    this.now = options.now ?? (() => new Date())
    this.nextSessionId = options.nextSessionId ?? (() => `fusion-sidekick-${randomUUID()}`)
  }

  /**
   * Resolve the domain of a Session.
   *
   * A reserved Sidekick Session belongs to the Lead Session recorded with its
   * binding; any other Session is treated as its own root. Returning `undefined`
   * for an unknown Session is deliberate: a tool call from a Session the host
   * never bound must not silently create a domain.
   * @param sessionId - native Session performing the call.
   * @returns the Lead Session id, or undefined when the Session is unbound.
   */
  leadSessionOf(sessionId: string): string | undefined {
    for (const [leadSessionId, domain] of this.domains) {
      if (domain.activationBySession.has(sessionId)) return leadSessionId
    }
    return undefined
  }

  /**
   * Resolve the domain a role check uses.
   *
   * A bound Sidekick maps to its Lead; any other Session is its own root, which
   * is how the Lead Session itself participates.
   * @param sessionId - native Session performing the call.
   * @returns the Lead Session id.
   */
  domainOf(sessionId: string): string {
    return this.leadSessionOf(sessionId) ?? sessionId
  }

  /** Read or create the domain record for one Lead Session. */
  private domain(leadSessionId: string) {
    let record = this.domains.get(leadSessionId)
    if (record === undefined) {
      record = { activations: [], activationBySession: new Map(), communications: [], handoffs: [] }
      this.domains.set(leadSessionId, record)
    }
    return record
  }

  /**
   * Withdraw a Session's execution eligibility for the rest of its turn.
   *
   * Accepting a handoff means the handing-off program must not start more
   * business work, even if its \`run_code\` program catches the guard failure
   * and tries again. The host clears the mark when the next role takes over.
   * @param sessionId - the Session whose execution authority is withdrawn.
   */
  revokeExecution(sessionId: string): void {
    this.revoked.add(sessionId)
  }

  /**
   * Restore execution eligibility.
   * @param sessionId - the Session to clear.
   */
  restoreExecution(sessionId: string): void {
    this.revoked.delete(sessionId)
  }

  /**
   * Whether a Session may currently execute a business tool.
   * @param sessionId - the Session to test.
   * @returns true when a host-level authority decision withdrew its eligibility.
   */
  isExecutionRevoked(sessionId: string): boolean {
    return this.revoked.has(sessionId)
  }

  /**
   * Append one communication record.
   * @param actor - host-resolved domain actor.
   * @param input - validated tool arguments.
   * @returns the retained record.
   */
  communicate(actor: DomainActor, input: CollabCommunicateInput): CommunicationRecord {
    const domain = this.domain(actor.leadSessionId)
    const record: CommunicationRecord = {
      recordId: `comm_${randomUUID()}`,
      leadSessionId: actor.leadSessionId,
      role: actor.role,
      sessionId: actor.sessionId,
      seq: domain.communications.length + 1,
      content: input.content,
      tags: input.tags ?? [],
      createdAt: this.now().toISOString(),
    }
    domain.communications.push(record)
    return record
  }

  /**
   * List the domain's communication records in creation order.
   * @param leadSessionId - the domain to read.
   * @returns a detached copy.
   */
  communications(leadSessionId: string): readonly CommunicationRecord[] {
    return [...(this.domains.get(leadSessionId)?.communications ?? [])]
  }

  /**
   * Reserve a Sidekick Session id and record its deterministic activation binding.
   *
   * The id is reserved BEFORE the native child Agent exists, so the host's
   * `agent/created` listener can look the binding up by exact Session id instead
   * of inferring identity from global state.
   * @param input - host-supplied activation inputs.
   * @returns the binding, including the reserved Session id.
   */
  prepareActivation(input: PrepareActivationInput): ActivationBinding {
    const domain = this.domain(input.leadSessionId)
    const binding: ActivationBinding = {
      activationId: `act_${randomUUID()}`,
      sessionId: this.nextSessionId(),
      leadSessionId: input.leadSessionId,
      role: 'sidekick',
      strategy: input.strategy,
      route: input.route,
      sourceSessionId: input.sourceSessionId,
      ...input.continuation === undefined || input.continuation.trim().length === 0
        ? {}
        : { continuation: input.continuation },
      ...input.taskId === undefined ? {} : { taskId: input.taskId },
      createdAt: this.now().toISOString(),
    }
    domain.activations.push(binding)
    domain.activationBySession.set(binding.sessionId, binding)
    return binding
  }

  /**
   * Read the activation binding of a reserved Session.
   * @param sessionId - native Session id.
   * @returns the binding, or undefined when the Session is not a reserved Sidekick.
   */
  activationFor(sessionId: string): ActivationBinding | undefined {
    for (const domain of this.domains.values()) {
      const binding = domain.activationBySession.get(sessionId)
      if (binding !== undefined) return binding
    }
    return undefined
  }

  /**
   * Record one handoff intent.
   * @param actor - host-resolved domain actor.
   * @param input - validated tool arguments.
   * @param activation - activation prepared by a delegation, when applicable.
   * @returns the recorded intent.
   */
  recordHandoff(actor: DomainActor, input: CollabHandoffInput, activation?: ActivationBinding): HandoffRecord {
    const domain = this.domain(actor.leadSessionId)
    const record: HandoffRecord = {
      handoffId: `handoff_${randomUUID()}`,
      leadSessionId: actor.leadSessionId,
      sourceSessionId: actor.sessionId,
      sourceRole: actor.role,
      kind: input.kind,
      message: input.message,
      communicationRefs: input.communicationRefs ?? [],
      state: 'prepared',
      createdAt: this.now().toISOString(),
      ...activation === undefined ? {} : { activation },
    }
    domain.handoffs.push(record)
    return record
  }

  /**
   * Mark one handoff intent as committed.
   * @param handoffId - intent identity.
   * @returns the committed record, or undefined when the id is unknown.
   */
  commitHandoff(handoffId: string): HandoffRecord | undefined {
    for (const domain of this.domains.values()) {
      const index = domain.handoffs.findIndex(record => record.handoffId === handoffId)
      if (index === -1) continue
      const current = domain.handoffs[index]!
      const committed: HandoffRecord = { ...current, state: 'committed' }
      domain.handoffs[index] = committed
      return committed
    }
    return undefined
  }

  /**
   * Set the domain's Stop latch.
   * @param leadSessionId - the domain to stop.
   * @param reason - operator-facing reason retained for audit.
   * @returns the latch record.
   */
  stop(leadSessionId: string, reason: string): StopRecord {
    const domain = this.domain(leadSessionId)
    const record: StopRecord = { leadSessionId, stoppedAt: this.now().toISOString(), reason }
    domain.stop = record
    return record
  }

  /**
   * Whether the domain's Stop latch is set.
   * @param leadSessionId - the domain to test.
   * @returns true once stopped; never clears by itself.
   */
  isStopped(leadSessionId: string): boolean {
    return this.domains.get(leadSessionId)?.stop !== undefined
  }

  /**
   * Snapshot one domain for the client and for tests.
   * @param leadSessionId - the domain to read.
   * @returns a detached, ordered snapshot.
   */
  snapshot(leadSessionId: string): DomainSnapshot {
    const domain = this.domains.get(leadSessionId)
    return {
      leadSessionId,
      stopRequested: domain?.stop !== undefined,
      activations: [...(domain?.activations ?? [])],
      handoffs: [...(domain?.handoffs ?? [])],
      communications: [...(domain?.communications ?? [])],
    }
  }
}