/**
 * Fusion client view of the native connection lifecycle.
 *
 * A disconnected browser keeps the last validated projection, but that value is
 * a snapshot, not live authority: approvals, recovery confirmations and control
 * actions stay disabled until a connection generation is established again. The
 * Host never accepts a stale decision anyway; this module only makes the client
 * honest about it and prevents queued replays.
 *
 * @module @dsh-fusion-mode/client/connection
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react'

/** Native connection state as the browser wire service reports it. */
export type FusionConnectionState = 'connected' | 'disconnected' | 'connecting' | undefined

/** The observable connection state the wire service exposes. */
export interface FusionConnectionSource {
  /** Current state, or undefined before the first connection outcome. */
  getSnapshot(): FusionConnectionState
  /** Subscribe to state changes. */
  subscribe(listener: () => void): () => void
}

/**
 * Whether control actions may be submitted in one connection state.
 *
 * Only a connected generation proves the Host is reachable. `connecting` and an
 * unknown state are treated as not connected, so a stale decision is never
 * queued against an authority the client cannot observe.
 * @param state - current connection state.
 * @returns true only while connected.
 */
export function connectionAllowsDecisions(state: FusionConnectionState): boolean {
  return state === 'connected'
}

/**
 * Read-only liveness probe for the decision surfaces.
 *
 * The native wire service is the first source for connection state, but a
 * blocked TCP path can leave an established WebSocket looking open. A decision
 * surface therefore also verifies that the Host really answers a cheap,
 * model-free read; two consecutive failures mark the view stale until a read
 * succeeds again. The probe never writes, never replays a command and never
 * creates a model request.
 */
export class FusionLiveness {
  private alive: boolean | null = null

  private running = false

  private timer: ReturnType<typeof setInterval> | null = null

  private inFlight = false

  private readonly listeners = new Set<() => void>()

  /**
   * @param probe - cheap read that resolves true when the Host answered.
   * @param intervalMs - probe cadence while a decision surface is mounted.
   */
  constructor(private readonly probe: () => Promise<boolean>, private readonly intervalMs = 5000) {}

  /** Current liveness: null before the first outcome. */
  getSnapshot = (): boolean | null => this.alive

  /** Subscribe to liveness changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Start probing while at least one decision surface is mounted. */
  start(): void {
    if (this.running) return
    this.running = true
    void this.tick()
    this.timer = setInterval(() => { void this.tick() }, this.intervalMs)
  }

  /** Stop probing and release the interval. */
  stop(): void {
    this.running = false
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  /** Run one probe unless one is still in flight. */
  private async tick(): Promise<void> {
    if (this.inFlight || !this.running) return
    this.inFlight = true
    let next: boolean
    try {
      next = await this.probe()
    } catch {
      next = false
    } finally {
      this.inFlight = false
    }
    if (!this.running) return
    if (next === this.alive) return
    this.alive = next
    for (const listener of this.listeners) listener()
  }
}

/**
 * Mount one liveness probe for the component lifetime.
 * @param liveness - the probe, when the wire services exist.
 * @returns the current liveness (null before the first outcome).
 */
export function useFusionLiveness(liveness: FusionLiveness | undefined): boolean | null {
  useEffect(() => {
    liveness?.start()
    return () => { liveness?.stop() }
  }, [liveness])
  const subscribe = useCallback((listener: () => void) => liveness?.subscribe(listener) ?? (() => undefined), [liveness])
  const getSnapshot = useCallback(() => liveness?.getSnapshot() ?? null, [liveness])
  return useSyncExternalStore(subscribe, getSnapshot, () => null)
}

/**
 * Read the current connection state, re-rendering on change.
 * @param source - observable connection source, when the wire service exists.
 * @returns the current state.
 */
export function useConnectionState(source: FusionConnectionSource | undefined): FusionConnectionState {
  const subscribe = useCallback((listener: () => void) => source?.subscribe(listener) ?? (() => undefined), [source])
  const getSnapshot = useCallback(() => source?.getSnapshot() ?? undefined, [source])
  return useSyncExternalStore(subscribe, getSnapshot, () => undefined)
}
