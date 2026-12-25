/**
 * Resource addresses of the Fusion Sidekick workspace.
 *
 * A right-Sidebar resource address is the only navigation identity the native
 * column records. The address names the Lead that owns the Sidekick tab and the
 * exact Sidekick Session to render; it never carries execution authority.
 *
 * @module @dsh-fusion-preset/client/address
 */

/** Resource protocol owned by the Fusion client. */
export const FUSION_CHAT_PROTOCOL = 'fusionchat'

/** Implementing type identity registered in the tab registry and its slot keys. */
export const FUSION_SIDEBAR_TAB_ID = 'fusion-sidekick'

/** Tab discriminator the resource is opened as (the definition's `kind`). */
export const FUSION_TAB_KIND = FUSION_CHAT_PROTOCOL

/** Address prefix of one embedded Sidekick conversation. */
export const FUSION_CHAT_PREFIX = 'dsh-resource://' + FUSION_CHAT_PROTOCOL + '/session/'

/** Parsed identity of one Sidekick resource address. */
export interface FusionSidekickAddress {
  /** Fusion Lead Session the tab belongs to. */
  readonly leadSessionId: string
  /** Sidekick Native Session the pane renders. */
  readonly sidekickSessionId: string
}

/**
 * Compose the canonical Sidekick resource address.
 * @param leadSessionId - Fusion Lead identity.
 * @param sidekickSessionId - Sidekick Native Session identity.
 * @returns the resource address.
 */
export function fusionSidekickAddress(leadSessionId: string, sidekickSessionId: string): string {
  return FUSION_CHAT_PREFIX + encodeURIComponent(sidekickSessionId) + '?lead=' + encodeURIComponent(leadSessionId)
}

/**
 * Decode one resource path segment into a non-empty Session identity.
 *
 * Exported for the defensive empty-segment arm: the parser's own segment list
 * is already filtered non-empty, so only a direct unit test can reach it.
 * @internal
 * @param segment - raw path segment from the address.
 * @returns the decoded identity, or undefined when it is empty or malformed.
 */
export function decodeSidekickSegment(segment: string): string | undefined {
  try {
    const value = decodeURIComponent(segment)
    return value === '' ? undefined : value
  } catch {
    return undefined
  }
}

/**
 * Parse one Sidekick resource address.
 * @param value - possible resource address.
 * @returns the identities, or undefined for another or malformed address.
 */
export function parseFusionSidekickAddress(value: string): FusionSidekickAddress | undefined {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== FUSION_CHAT_PROTOCOL) return undefined
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 2 || parts[0] !== 'session') return undefined
  const leadSessionId = url.searchParams.get('lead')
  if (leadSessionId === null || leadSessionId === '') return undefined
  const sidekickSessionId = decodeSidekickSegment(parts[1] as string)
  if (sidekickSessionId === undefined) return undefined
  return { leadSessionId, sidekickSessionId }
}
