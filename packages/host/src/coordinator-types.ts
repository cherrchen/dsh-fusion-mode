/**
 * Types shared by the collaboration coordinator and the native integration.
 *
 * @module @dsh-fusion-mode/host/coordinator-types
 */

import type { FusionActivation } from '@dsh-fusion-mode/contracts'

/** One reserved Sidekick activation binding. */
export interface ActivationBinding extends FusionActivation {
  /** Host-assigned identity of this activation. */
  readonly activationId: string
  /** Session that requested the delegation. */
  readonly sourceSessionId: string
  /** UTC ISO creation time. */
  readonly createdAt: string
}
