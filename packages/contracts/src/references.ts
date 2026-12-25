/**
 * Trustworthy scope-bound references shared by the collaboration tools.
 *
 * Every model-visible reference to a collaboration record carries the scope tag
 * of the Lead Session that owns it. The tag is a routing hint, not a secret: it
 * lets the host refuse a foreign reference *before* reading any other domain, so
 * a refusal never depends on whether that other domain holds the record. The
 * authoritative check is still the scoped database read that follows.
 *
 * The format is `<scopeTag>~<rawId>`. A reference without the separator is a
 * legacy M1–M3 identifier whose scope cannot be proven; the host reads it inside
 * the current domain and refuses a miss instead of guessing.
 *
 * @module @dsh-fusion-preset/contracts/references
 */

/** Every collaboration record family a model-visible reference may name. */
export const FUSION_REF_KINDS = ['comm', 'ev', 'cont', 'repair'] as const

/** One collaboration record family. */
export type FusionRefKind = typeof FUSION_REF_KINDS[number]

/** Separator between the scope tag and the raw record identity. */
export const REF_SCOPE_SEPARATOR = '~'

/** Length of one scope tag in lowercase hexadecimal characters. */
export const REF_SCOPE_TAG_LENGTH = 12

/** One parsed model-visible reference. */
export interface ParsedFusionRef {
  /** Record family named by the raw identity prefix. */
  readonly kind: FusionRefKind | null
  /** Scope tag of the owning domain, or null for a legacy unscoped identity. */
  readonly scopeTag: string | null
  /** Stable record identity inside its domain. */
  readonly rawId: string
}

/** Record-identity prefixes, one per family. */
const KIND_PREFIX: Readonly<Record<FusionRefKind, string>> = {
  comm: 'comm_',
  ev: 'ev_',
  cont: 'cont_',
  repair: 'rep_',
}

/**
 * Derive the scope tag of one Lead Session.
 *
 * A pure FNV-1a 64-bit digest keeps this package dependency-free. The tag only
 * has to separate domains deterministically; a collision would turn a foreign
 * reference into an in-domain miss, which the fallback rules already handle
 * conservatively.
 * @param leadSessionId - Lead Session identity of the domain.
 * @returns twelve lowercase hexadecimal characters.
 */
export function scopeTagOf(leadSessionId: string): string {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const mask = 0xffffffffffffffffn
  for (let index = 0; index < leadSessionId.length; index += 1) {
    hash ^= BigInt(leadSessionId.charCodeAt(index))
    hash = (hash * prime) & mask
  }
  return hash.toString(16).padStart(16, '0').slice(0, REF_SCOPE_TAG_LENGTH)
}

/**
 * Build the model-visible reference of one record.
 * @param scopeTag - owning domain tag.
 * @param rawId - stable record identity inside that domain.
 * @returns the scoped reference.
 */
export function formatScopedRef(scopeTag: string, rawId: string): string {
  return scopeTag + REF_SCOPE_SEPARATOR + rawId
}

/**
 * Detect the record family a raw identity names.
 * @param rawId - stable record identity.
 * @returns the family, or null when the prefix is unknown.
 */
export function refKindOf(rawId: string): FusionRefKind | null {
  for (const kind of FUSION_REF_KINDS) {
    if (rawId.startsWith(KIND_PREFIX[kind])) return kind
  }
  return null
}

/**
 * Parse one model-visible reference.
 * @param ref - reference supplied by a model.
 * @returns the parsed reference, or null when the text cannot be a reference.
 */
export function parseFusionRef(ref: string): ParsedFusionRef | null {
  if (typeof ref !== 'string' || ref.length === 0) return null
  const separator = ref.indexOf(REF_SCOPE_SEPARATOR)
  if (separator < 0) {
    return { kind: refKindOf(ref), scopeTag: null, rawId: ref }
  }
  const scopeTag = ref.slice(0, separator)
  const rawId = ref.slice(separator + REF_SCOPE_SEPARATOR.length)
  if (scopeTag.length !== REF_SCOPE_TAG_LENGTH) return null
  for (const character of scopeTag) {
    if (!'0123456789abcdef'.includes(character)) return null
  }
  if (rawId.length === 0 || rawId.includes(REF_SCOPE_SEPARATOR)) return null
  return { kind: refKindOf(rawId), scopeTag, rawId }
}

/**
 * Whether one reference was minted by a scoped host.
 * @param parsed - parsed reference.
 * @returns whether the lexical scope tag is present.
 */
export function hasTrustworthyScope(parsed: ParsedFusionRef): parsed is ParsedFusionRef & { readonly scopeTag: string } {
  return parsed.scopeTag !== null
}
