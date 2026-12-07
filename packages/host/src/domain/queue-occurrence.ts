/**
 * Trusted user-send identity at the post-Stop queue-authorisation boundary.
 *
 * The native prompt Remote stamps every accepted user prompt with the client
 * request identity it minted. Internal automation can also deliver a message
 * with a bare `user` source, so the source kind alone is not authentication:
 * only the stamped request identity proves a genuine user send occurrence.
 *
 * @module @dsh-fusion-mode/host/domain/queue-occurrence
 */

/**
 * Read the native prompt request identity of one real user send occurrence.
 * @param data - pending inbox message or session event payload.
 * @returns the request identity, or undefined when this is not a proven user send.
 */
export function nativeUserRequestIdOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('source' in data)) return undefined
  const source = data.source
  if (typeof source !== 'object' || source === null || !('kind' in source) || source.kind !== 'user') return undefined
  if (!('rpcId' in source) || typeof source.rpcId !== 'string' || source.rpcId.length === 0) return undefined
  return source.rpcId
}
