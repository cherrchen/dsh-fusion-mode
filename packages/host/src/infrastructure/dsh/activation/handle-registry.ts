/**
 * Process-local registry of native activation handles.
 *
 * A handle is keyed by the Activation that owns it, never by Session alone: one
 * Sidekick Session accumulates several Activations, and a late settlement of an
 * older Activation must not release the newer handle. Each entry carries the
 * domain, Session, Batch, generation and the AbortController the Stop path
 * aborts, so an in-flight startup is cancellable before its receipt arrives.
 *
 * @module @dsh-fusion-mode/host/infrastructure/dsh/activation/handle-registry
 */

/** One registered native activation attempt. */
export interface ActivationHandle {
  /** Collaboration domain the handle belongs to. */
  readonly leadSessionId: string
  /** Activation that owns the handle. */
  readonly activationId: string
  /** Native Session the activation drives. */
  readonly sessionId: string
  /** Batch attribution, when the activation belongs to one. */
  readonly batchId: string | null
  /** Execution generation the handle was registered under. */
  readonly epoch: number
  /** Cancellation signal shared with the native call. */
  readonly controller: AbortController
}

/** One registered handle and its release callback. */
interface RegisteredHandle extends ActivationHandle {
  /** Dispose the native resource; idempotent. */
  dispose: (() => Promise<void>) | null
  /** Whether this handle was released. */
  released: boolean
}

/** Process-local activation handle registry. */
export class ActivationHandleRegistry {
  private readonly handles = new Map<string, RegisteredHandle>()

  private readonly currentBySession = new Map<string, string>()

  /**
   * Register one activation attempt.
   * @param handle - domain, identities, generation and controller.
   * @returns the registration handle used to bind a disposer and to release.
   */
  register(handle: ActivationHandle): {
    /** Attach the native disposer once the receipt arrives. */
    readonly bind: (dispose: () => Promise<void>) => void
    /** Release this exact activation; a newer activation of the same Session is untouched. */
    readonly release: () => Promise<void>
  } {
    const entry: RegisteredHandle = { ...handle, dispose: null, released: false }
    this.handles.set(handle.activationId, entry)
    this.currentBySession.set(handle.sessionId, handle.activationId)
    return {
      bind: (dispose) => {
        entry.dispose = dispose
      },
      release: () => this.release(handle.activationId),
    }
  }

  /**
   * The activation currently registered for one Session.
   * @param sessionId - native Session id.
   * @returns the current activation handle, or undefined.
   */
  currentOf(sessionId: string): ActivationHandle | undefined {
    const activationId = this.currentBySession.get(sessionId)
    if (activationId === undefined) return undefined
    return this.handles.get(activationId)
  }

  /**
   * Abort one activation attempt and dispose its native resource.
   * @param activationId - activation identity.
   * @returns after the native disposer (when bound) settled.
   */
  async cancel(activationId: string): Promise<void> {
    const entry = this.handles.get(activationId)
    if (entry === undefined) return
    entry.controller.abort(new Error('collaboration stopped'))
    await this.release(activationId)
  }

  /**
   * Abort and release every handle of one collaboration domain.
   * @param leadSessionId - domain key.
   * @returns the activations that were live when the abort began.
   */
  async abortDomain(leadSessionId: string, onEntry?: (handle: ActivationHandle) => void): Promise<void> {
    const entries = [...this.handles.values()].filter(entry => entry.leadSessionId === leadSessionId && !entry.released)
    for (const entry of entries) {
      entry.controller.abort(new Error('collaboration stopped'))
      onEntry?.(entry)
      await this.release(entry.activationId)
    }
  }

  /**
   * List the still-registered activations of one domain.
   * @param leadSessionId - domain key.
   * @returns live handles.
   */
  liveOf(leadSessionId: string): readonly ActivationHandle[] {
    return [...this.handles.values()].filter(entry => entry.leadSessionId === leadSessionId && !entry.released)
  }

  /**
   * Release one activation without aborting it (normal settlement).
   * @param activationId - activation identity.
   * @returns after the bound disposer settled.
   */
  async release(activationId: string): Promise<void> {
    const entry = this.handles.get(activationId)
    if (entry === undefined || entry.released) return
    entry.released = true
    this.handles.delete(activationId)
    if (this.currentBySession.get(entry.sessionId) === activationId) this.currentBySession.delete(entry.sessionId)
    if (entry.dispose !== null) {
      try {
        await entry.dispose()
      } catch {
        // Teardown failures are reported by the native seam; the registry entry must still be gone.
      }
    }
  }

  /**
   * Release the handle of one Session only when it is the expected activation.
   * @param sessionId - native Session id.
   * @param activationId - activation that settled.
   * @returns whether the handle was released.
   */
  async releaseIfCurrent(sessionId: string, activationId: string): Promise<boolean> {
    if (this.currentBySession.get(sessionId) !== activationId) return false
    await this.release(activationId)
    return true
  }

  /** Release every handle without aborting (host teardown). */
  async clear(): Promise<void> {
    const ids = [...this.handles.keys()]
    for (const id of ids) await this.release(id)
  }

  /** Number of registered activations across all domains. */
  get size(): number {
    return this.handles.size
  }
}
