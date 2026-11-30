/**
 * Ownership resolution for one Fusion Sidekick resource address.
 *
 * A resource address is navigation input, never authority. The client may open
 * a Sidekick pane only when the native Session relation names the claimed Lead
 * as parent, or, when the client controller has no relation yet, when the
 * Host-published projection of that exact Lead names the exact Sidekick. The
 * provider never trusts the address's own parent claim.
 *
 * @module @dsh-fusion-mode/client/resource
 */

import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { FusionSidekickAddress } from './address.ts'
import { leadStoreOf } from './projection.ts'

/** Target shape accepted by the client Session controller's `retain`. */
export interface FusionSidekickTarget {
  readonly parentSessionId: SessionId
  readonly childSessionId: SessionId
  readonly mode: 'continuable' | 'one-shot' | 'unknown'
}

/**
 * Resolve the verified native target of one Sidekick resource address.
 * @param sessions - client Session controller.
 * @param parsed - parsed resource address.
 * @returns the target to retain.
 * @throws when the address names a different native parent or no projection
 *   binds the exact Sidekick to the claimed Lead.
 */
export function resolveFusionSidekickTarget(sessions: ISessions, parsed: FusionSidekickAddress): FusionSidekickTarget {
  const native = sessions.subagentAddress(parsed.sidekickSessionId as SessionId)
  if (native !== undefined && String(native.parentSessionId) !== parsed.leadSessionId) {
    throw new Error('dsh-fusion-mode: the Sidekick resource address names a different native parent')
  }
  if (native === undefined) {
    const view = leadStoreOf(sessions, parsed.leadSessionId)?.getSnapshot() ?? null
    if (view === null || !view.present || view.leadSessionId !== parsed.leadSessionId
      || view.sidekickSessionId !== parsed.sidekickSessionId) {
      throw new Error('dsh-fusion-mode: the Sidekick resource address is not bound to the claimed Lead')
    }
  }
  return native ?? {
    parentSessionId: parsed.leadSessionId as SessionId,
    childSessionId: parsed.sidekickSessionId as SessionId,
    mode: 'continuable' as const,
  }
}
