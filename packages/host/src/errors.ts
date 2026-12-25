/**
 * Stable failures of the Fusion Mode host surface.
 *
 * A collaboration tool failure is model-visible: the model has to be able to
 * tell "the host refused this operation" apart from "the operation crashed", so
 * every rejection carries one of the {@link FusionErrorCode}s declared by
 * `@dsh-fusion-preset/contracts`.
 *
 * @module @dsh-fusion-preset/host/errors
 */

import type { FusionErrorCode } from '@dsh-fusion-preset/contracts'

/** A refusal or conflict raised by the collaboration domain. */
export class FusionModeError extends Error {
  /** Stable code the model and the client can branch on. */
  readonly code: FusionErrorCode

  constructor(code: FusionErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'FusionModeError'
    this.code = code
  }
}
