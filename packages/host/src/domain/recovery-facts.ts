/**
 * Explicit unresolved-fact identities of the recovery authority.
 *
 * A recovery case is judged against the exact durable identities it names in
 * `summaryJson.occurrence`: the uncertain effect IDs and uncertain activation
 * IDs the user was shown and confirmed. Anything not enumerated is never
 * acknowledged — a historical case without explicit facts authorizes none.
 *
 * @module @dsh-fusion-preset/host/domain/recovery-facts
 */

import type { RecoveryCaseRecord } from '@dsh-fusion-preset/contracts'
import type { FusionTransaction } from '../infrastructure/persistence/sqlite/fusion-store.ts'

/** The explicit unresolved identities one recovery case names. */
export interface RecoveryFacts {
  /** Uncertain effect identities the case enumerates. */
  readonly effects: readonly string[]
  /** Uncertain activation identities the case enumerates. */
  readonly activations: readonly string[]
}

/**
 * Parse the explicit unresolved identities one case recorded.
 * @param record - persisted recovery case.
 * @returns the sorted unique ID sets, or null when the case names no facts.
 */
export function recoveryFactsOfCase(record: RecoveryCaseRecord): RecoveryFacts | null {
  try {
    const occurrence = (JSON.parse(record.summaryJson) as { readonly occurrence?: Record<string, unknown> } | null)?.occurrence
    if (occurrence === undefined || !Array.isArray(occurrence.effects) || !Array.isArray(occurrence.activations) || !occurrence.effects.every(id => typeof id === 'string') || !occurrence.activations.every(id => typeof id === 'string')) return null
    return { effects: [...new Set(occurrence.effects as string[])].sort(), activations: [...new Set(occurrence.activations as string[])].sort() }
  } catch { return null }
}

/**
 * Compute the current recovery authority of one domain.
 *
 * `unknown` holds the uncertain identities no confirmed case has ever
 * enumerated: they still block convergence and Resume. `effective` and `sent`
 * hold the live-fact predicates every admission check shares.
 * @param tx - scoped domain transaction.
 * @returns the current unresolved and in-flight facts.
 */
export function recoveryAuthority(tx: FusionTransaction) {
  const acknowledged = new Set(tx.recoveryCasesInState('confirmed').flatMap(record => recoveryFactsOfCase(record)?.activations ?? []))
  const activations = tx.activations()
  return {
    unknown: {
      effects: tx.effectsInState('uncertain').map(effect => String(effect.effectId)).sort(),
      activations: activations.filter(a => a.state === 'uncertain' && !acknowledged.has(String(a.activationId))).map(a => String(a.activationId)).sort(),
    },
    effective: activations.some(a => a.state === 'prepared' || a.state === 'starting' || a.state === 'started'),
    sent: tx.effectsInState('sent').length !== 0,
  }
}
