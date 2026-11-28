/**
 * Unified native-effect dispatch.
 *
 * A durable effect leaves `intended` only in one synchronous block that also
 * starts the native call, so a user Stop can never slip between the final
 * authority check and the side effect. Everything that may wait — dynamic
 * imports, Agent-handle lookups, parameter assembly — happens in the
 * preparation phase, before the finalization, and is cancellable through the
 * AbortSignal the surrounding Stop aborts.
 *
 * Three states stay distinct:
 * - refused before `sent`: the effect was never attempted;
 * - accepted: a native receipt was observed and recorded;
 * - attempted but unsettled: the caller records `uncertain`, never a retry.
 *
 * @module @dsh-fusion-mode/host/application/effect-executor
 */

/** One native receipt identity and, when the seam exposes one, the resource disposer bound to it. */
export interface NativeReceipt {
  /** Receipt identity recorded on the effect. */
  readonly id: string
  /** Release the accepted native resource when the activation settles. */
  readonly dispose?: () => Promise<void>
}

/** One effect dispatch attempt. */
export interface EffectDispatch<TPrepared, TValidated> {
  /**
   * Await everything the native call needs. Runs while the attempt is still
   * cancellable and before any durable `sent` marker is written.
   * @param signal - cancellation signal aborted by Stop or teardown.
   */
  prepare(signal: AbortSignal): Promise<TPrepared>
  /**
   * Re-validate authority and mark the effect sent. Must be synchronous and must
   * not await: it is the last durable step before the native invocation.
   * @param prepared - preparation result.
   * @returns the validated native invocation, or null when the dispatch must be refused.
   */
  finalize(prepared: TPrepared): TValidated | null
  /**
   * Start the native operation. Called synchronously after {@link finalize}.
   * @param validated - validated invocation.
   * @param prepared - preparation result the invocation parameters came from.
   */
  invoke(validated: TValidated, prepared: TPrepared): Promise<NativeReceipt>
  /**
   * Record the native receipt.
   * @param receipt - receipt identity.
   */
  accepted(receipt: NativeReceipt): Promise<void>
  /**
   * Record a known failure after the native seam rejected before publication.
   * @param reason - failure reason.
   */
  failed(reason: string): Promise<void>
  /**
   * Record that the native outcome cannot be confirmed. Never retried.
   * @param reason - uncertainty reason.
   */
  uncertain(reason: string): Promise<void>
}

/** Terminal outcome of one dispatch attempt. */
export type DispatchOutcome = 'accepted' | 'refused' | 'cancelled' | 'failed' | 'uncertain'

/**
 * Dispatch one native effect under the M3 contract.
 * @param dispatch - the effect's preparation, finalization and invocation.
 * @param controller - per-attempt controller the owner aborts on Stop.
 * @returns the outcome of this attempt.
 */
export async function dispatchNativeEffect<TPrepared, TValidated>(
  dispatch: EffectDispatch<TPrepared, TValidated>,
  controller: AbortController,
): Promise<DispatchOutcome> {
  let prepared: TPrepared
  try {
    prepared = await dispatch.prepare(controller.signal)
  } catch (error) {
    if (controller.signal.aborted) return 'cancelled'
    await dispatch.failed(describe(error))
    return 'failed'
  }
  if (controller.signal.aborted) return 'cancelled'
  let validated: TValidated | null
  try {
    validated = dispatch.finalize(prepared)
  } catch (error) {
    await dispatch.failed(describe(error))
    return 'failed'
  }
  if (validated === null) return 'refused'
  let receipt: NativeReceipt
  try {
    receipt = await dispatch.invoke(validated, prepared)
  } catch (error) {
    if (controller.signal.aborted) {
      // Local seams reject after cleaning unpublished resources: an aborted
      // attempt before publication is a known non-side-effect, not uncertainty.
      await dispatch.failed('the attempt was cancelled before publication: ' + describe(error))
      return 'failed'
    }
    await dispatch.failed(describe(error))
    return 'failed'
  }
  try {
    await dispatch.accepted(receipt)
    return 'accepted'
  } catch (error) {
    await dispatch.uncertain('the native receipt could not be recorded: ' + describe(error))
    return 'uncertain'
  }
}

/** Render one thrown value as an operator-facing reason. */
function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}