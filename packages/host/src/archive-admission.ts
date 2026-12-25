/**
 * Fusion's contribution to the native Session archive contract.
 *
 * rc.5 has no Session delete operation; it has archive/unarchive, and a plain
 * archive of a Session with running work is refused with the activity families
 * the composed providers report. A Fusion Lead can own a live Sidekick Agent
 * that the native Agent/subagent families do not own, so the plugin declares
 * its own family and reports the Sidekick identities that would keep running.
 *
 * @module dsh-fusion-preset/archive-admission
 */

// The kind map is declared by the package's type subpath, so the augmentation
// has to target that module, not the root that merely re-exports it.
import type { SessionActivity } from '@deepseek-ai/dsh-workspace'
import type {} from '@deepseek-ai/dsh-workspace/types'

declare module '@deepseek-ai/dsh-workspace/types' {
  interface SessionActivityKindMap {
    /** A Fusion collaboration domain with a live Sidekick or a held approval. */
    fusion: true
  }
}

/** Activity family this plugin reports to the native archive admission. */
export const FUSION_ARCHIVE_ACTIVITY_KIND = 'fusion' as const

/**
 * Build the Fusion activity entry of one Lead Session.
 * @param sidekickIds - live or retained Sidekick identities that would keep running.
 * @param heldApprovals - number of approval occurrences this Host is holding.
 * @returns the activity entry, or undefined when the domain runs nothing.
 */
export function fusionArchiveActivityOf(sidekickIds: readonly string[], heldApprovals: number): SessionActivity | undefined {
  if (sidekickIds.length === 0 && heldApprovals === 0) return undefined
  return {
    kind: FUSION_ARCHIVE_ACTIVITY_KIND,
    ...sidekickIds.length === 0
      ? {}
      : { items: sidekickIds.map(id => ({ id, label: 'Fusion Sidekick' })) },
  }
}
