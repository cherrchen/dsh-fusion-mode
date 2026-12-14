/**
 * Equivalent local implementation of the client snapshot store.
 *
 * The published `@deepseek-ai/dsh-client-store` engine carries `zustand` and
 * `immer` as unbundled leaf dependencies of the real application's module
 * loader; neither is installed in this workspace. The settings form model only
 * consumes the store's observable contract — one synchronous snapshot, one
 * notification per change, and whole-value replacement — so the test runner
 * resolves this equivalent implementation instead (vitest.config.ts).
 *
 * @module tests/support/client-store
 */

/** One observable snapshot store. */
export interface SnapshotStore<T> {
  /** Read the current value. */
  getSnapshot(): T
  /** Observe replacements. */
  subscribe(listener: () => void): () => void
  /** Replace the whole value. */
  set(next: T): void
  /** Mutate a draft of the current value. */
  update(mutator: (draft: T) => void): void
}

/**
 * Create a synchronous snapshot store.
 * @param init - initial value.
 * @returns the store.
 */
export function createSnapshotStore<T>(init: T): SnapshotStore<T> {
  let value = init
  const listeners = new Set<() => void>()
  const notify = (): void => { for (const listener of [...listeners]) listener() }
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (next: T) => { value = next; notify() },
    update: (mutator: (draft: T) => void) => { mutator(value); notify() },
  }
}
