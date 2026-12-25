/**
 * Ownership resolution for one Fusion Sidekick resource address.
 *
 * A resource address is navigation input, never authority. The client may open
 * a Sidekick pane only when the Host-published projection of the claimed Lead
 * proves that the claimed Session is a Sidekick the domain really created
 * (current or historical), and any known native Session relation agrees with
 * that Lead. The provider never trusts the address's own parent claim, and a
 * matching native parent alone never admits an ordinary Agent Team child.
 *
 * @module @dsh-fusion-preset/client/resource
 */

import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { FusionProjectionView, FusionSidekickEntry } from '@dsh-fusion-preset/contracts'
import type { FusionSidekickAddress } from './address.ts'
import { leadStoreOf } from './projection.ts'

/** Target shape accepted by the client Session controller's `retain`. */
export interface FusionSidekickTarget {
  readonly parentSessionId: SessionId
  readonly childSessionId: SessionId
  readonly mode: 'continuable' | 'one-shot' | 'unknown'
}

/**
 * Read the bounded historical Sidekick identities of one projection.
 *
 * Exported for the defensive absent-history arm: the shared wire validator
 * normalizes an absent field to `[]` before the resolver sees it.
 * @internal
 * @param view - validated projection with an optional history field.
 * @returns the bounded history, or an empty list when the field is absent.
 */
export function sidekickHistoryOf(view: Pick<FusionProjectionView, 'sidekickHistory'>): readonly FusionSidekickEntry[] {
  return view.sidekickHistory ?? []
}

/**
 * Resolve the verified native target of one Sidekick resource address.
 *
 * Three independent facts must agree before a pane may open:
 *
 * 1. the claimed Lead is a real Fusion Lead (its Host projection says so);
 * 2. the claimed Sidekick is an identity that domain actually created, either
 *    the current Sidekick or one in its bounded history — a native child
 *    relation alone never proves Fusion ownership, and an ordinary Agent Team
 *    child with the same parent is refused;
 * 3. when the native relation is known, its parent must be that same Lead.
 *
 * The address itself is navigation input and proves nothing.
 * @param sessions - client Session controller.
 * @param parsed - parsed resource address.
 * @returns the target to retain.
 * @throws when any of the three facts disagrees.
 */
export function resolveFusionSidekickTarget(sessions: ISessions, parsed: FusionSidekickAddress): FusionSidekickTarget {
  const view = leadStoreOf(sessions, parsed.leadSessionId)?.getSnapshot() ?? null
  if (view === null || !view.present || view.leadSessionId !== parsed.leadSessionId) {
    throw new Error('dsh-fusion-preset: the resource address does not name a Fusion Lead')
  }
  const current = view.sidekickSessionId === parsed.sidekickSessionId
  const historical = sidekickHistoryOf(view).some(entry => entry.sessionId === parsed.sidekickSessionId)
  if (!current && !historical) {
    throw new Error('dsh-fusion-preset: the resource address names a Session that this Fusion domain never created as a Sidekick')
  }
  const native = sessions.subagentAddress(parsed.sidekickSessionId as SessionId)
  if (native !== undefined && String(native.parentSessionId) !== parsed.leadSessionId) {
    throw new Error('dsh-fusion-preset: the Sidekick resource address names a different native parent')
  }
  return native ?? {
    parentSessionId: parsed.leadSessionId as SessionId,
    childSessionId: parsed.sidekickSessionId as SessionId,
    mode: 'continuable' as const,
  }
}
