/**
 * The per-collaboration-domain serial command queue.
 *
 * Commands of one Lead Session run in submission order; different domains are
 * independent and never block each other on a global queue. The queue carries
 * no business state: a queued command re-reads the durable aggregate inside
 * its own transaction.
 *
 * Stop is the one control path that deliberately bypasses the queue. It writes
 * its latch in a short synchronous transaction so a command waiting on a
 * native effect or a user approval can never delay the user's Stop.
 *
 * @module @dsh-fusion-preset/host/application/command-queue
 */

/** One queued command function. */
export type DomainCommand<T> = () => Promise<T> | T

/** Serial command queue keyed by collaboration domain. */
export class DomainCommandQueue {
  private readonly tails = new Map<string, Promise<void>>()

  /**
   * Run one command after every earlier command of the same domain settled.
   * @param leadSessionId - domain key.
   * @param command - the command body.
   * @returns the command's own result or rejection.
   */
  run<T>(leadSessionId: string, command: DomainCommand<T>): Promise<T> {
    const previous = this.tails.get(leadSessionId) ?? Promise.resolve()
    const result = previous.then(command, command)
    this.tails.set(leadSessionId, result.then(() => undefined, () => undefined))
    return result
  }

  /**
   * Wait until the domain's queue is idle.
   * @param leadSessionId - domain key.
   */
  async idle(leadSessionId: string): Promise<void> {
    await this.tails.get(leadSessionId)
  }

  /** Number of domains with a recorded queue tail. */
  get size(): number {
    return this.tails.size
  }
}
