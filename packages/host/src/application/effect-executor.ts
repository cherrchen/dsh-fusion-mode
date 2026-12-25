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
 * @module @dsh-fusion-preset/host/application/effect-executor
 */

/** One native receipt identity and, when the seam exposes one, the resource disposer bound to it. */
export interface NativeReceipt {
  /** Receipt identity recorded on the effect. */
  readonly id: string
  /** Release the accepted native resource when the activation settles. */
  readonly dispose?: () => Promise<void>
}

/**
 * A failure the native seam can prove happened without delivering the effect.
 *
 * Throwing this after publication keeps the attempt `failed` instead of
 * `uncertain`: the seam has already cleaned up and no business authority moved.
 */
export class KnownEffectFailure extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KnownEffectFailure'
  }
}

/** Publication state of one native attempt. */
export interface EffectPublication {
  /** Record that the native seam may now have produced a side effect. */
  markPublished(): void
  /** Whether a side effect may already exist. */
  readonly published: boolean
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
   * Process-local admission fence.
   *
   * Checked in the same synchronous block as {@link finalize}, after every
   * awaitable preparation finished. It is the last place a teardown, a revoked
   * generation or a durability failure can stop the native side effect without
   * leaving an ambiguous journal entry.
   * @returns a refusal reason, or undefined when the effect may be sent.
   */
  admit?(): string | undefined
  /**
   * Re-validate authority and mark the effect sent. Must be synchronous and must
   * not await: it is the last durable step before the native invocation.
   * @param prepared - preparation result.
   * @returns the validated native invocation, or null when the dispatch must be refused.
   */
  finalize(prepared: TPrepared): TValidated | null
  /**
   * Start the native operation. Called synchronously after {@link finalize}.
   *
   * The implementation must call {@link EffectPublication.markPublished} at the
   * exact point the native seam may already have produced a side effect, before
   * awaiting it. An error raised afterwards cannot be proven side-effect-free
   * and therefore becomes `uncertain` instead of `failed`.
   * @param validated - validated invocation.
   * @param prepared - preparation result the invocation parameters came from.
   * @param publication - publication marker of this attempt.
   */
  invoke(validated: TValidated, prepared: TPrepared, publication: EffectPublication): Promise<NativeReceipt>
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
  // The admission fence runs after the last await and before the durable `sent`
  // marker: once it refuses, the effect was provably never sent, so the journal
  // records a known failure instead of an unknown outcome.
  if (dispatch.admit !== undefined) {
    const denial = dispatch.admit()
    if (denial !== undefined) {
      try {
        await dispatch.failed(denial)
      } catch {
        // The refusal itself is the safety property; a failed bookkeeping write
        // leaves the effect `intended`, which startup recovery fails safely.
      }
      return 'refused'
    }
  }
  let validated: TValidated | null
  try {
    validated = dispatch.finalize(prepared)
  } catch (error) {
    await dispatch.failed(describe(error))
    return 'failed'
  }
  if (validated === null) return 'refused'
  let published = false
  const publication: EffectPublication = {
    markPublished: () => { published = true },
    get published() { return published },
  }
  let receipt: NativeReceipt
  try {
    receipt = await dispatch.invoke(validated, prepared, publication)
  } catch (error) {
    if (error instanceof KnownEffectFailure) {
      await dispatch.failed(describe(error))
      return 'failed'
    }
    if (publication.published) {
      // The native seam may already have delivered the side effect; the
      // outcome is unknown and must never be retried or recorded as a failure.
      await dispatch.uncertain('the native outcome cannot be confirmed: ' + describe(error))
      return 'uncertain'
    }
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