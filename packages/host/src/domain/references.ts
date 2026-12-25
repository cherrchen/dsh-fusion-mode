/**
 * Host-side reference authorization.
 *
 * A model-visible reference is checked against the current domain's scope tag
 * BEFORE any record is read. A foreign tag is refused without touching another
 * domain, so neither the error code nor the payload reveals whether that record
 * exists elsewhere. A legacy reference without a tag is only accepted when the
 * scoped read finds it; a miss cannot be proven to be an in-domain miss and is
 * therefore refused rather than silently treated as missing.
 *
 * @module @dsh-fusion-preset/host/domain/references
 */

import {
  formatScopedRef,
  parseFusionRef,
  scopeTagOf,
  type FusionRefKind,
  type ParsedFusionRef,
} from '@dsh-fusion-preset/contracts'
import { FusionModeError } from '../errors.ts'

/** The reference scope of one collaboration domain. */
export interface ReferenceScope {
  /** Domain key. */
  readonly leadSessionId: string
  /** Routing tag derived from that key. */
  readonly scopeTag: string
}

/**
 * Resolve the reference scope of one Lead Session.
 * @param leadSessionId - domain key.
 * @returns the scope used to mint and to authorize references.
 */
export function referenceScopeOf(leadSessionId: string): ReferenceScope {
  return { leadSessionId, scopeTag: scopeTagOf(leadSessionId) }
}

/**
 * Mint the model-visible reference of one record of this domain.
 * @param scope - owning scope.
 * @param rawId - stable record identity.
 * @returns the scoped reference.
 */
export function mintRef(scope: ReferenceScope, rawId: string): string {
  return formatScopedRef(scope.scopeTag, rawId)
}

/** One authorized reference. */
export interface AuthorizedRef {
  /** Stable record identity inside this domain. */
  readonly rawId: string
  /** Whether the caller can be proven to have meant this domain. */
  readonly scopeProven: boolean
}

/**
 * Authorize one model-supplied reference against this domain.
 * @param ref - reference supplied by a model.
 * @param kind - required record family.
 * @param scope - current domain scope.
 * @returns the authorized raw identity.
 * @throws {FusionModeError} `INVALID_ARGUMENT` for a malformed or wrong-family reference.
 * @throws {FusionModeError} `NOT_AUTHORIZED` for a reference minted by another domain.
 */
export function authorizeRef(ref: string, kind: FusionRefKind, scope: ReferenceScope): AuthorizedRef {
  const parsed = parseFusionRef(ref)
  if (parsed === null) throw new FusionModeError('INVALID_ARGUMENT', 'the reference ' + ref + ' is not a valid collaboration record reference')
  assertKind(parsed, kind)
  if (parsed.scopeTag !== null && parsed.scopeTag !== scope.scopeTag) {
    throw new FusionModeError('NOT_AUTHORIZED', 'the reference ' + ref + ' belongs to another collaboration domain')
  }
  return { rawId: parsed.rawId, scopeProven: parsed.scopeTag !== null }
}

/**
 * Authorize a whole batch of references before any record is read.
 * @param refs - references supplied by a model.
 * @param kind - required record family.
 * @param scope - current domain scope.
 * @returns the authorized raw identities, in request order.
 */
export function authorizeRefs(refs: readonly string[], kind: FusionRefKind, scope: ReferenceScope): readonly AuthorizedRef[] {
  return refs.map(ref => authorizeRef(ref, kind, scope))
}

/**
 * Classify one authorized reference that no scoped record answered.
 *
 * Only a reference whose scope tag is this domain's tag may be treated as an
 * in-domain miss; a legacy unscoped reference stays unprovable and is refused.
 * @param authorized - authorized reference.
 * @param ref - the original reference text.
 * @returns the classification of the miss.
 */
export function classifyMiss(authorized: AuthorizedRef, ref: string): 'missing' | 'unproven' {
  void ref
  return authorized.scopeProven ? 'missing' : 'unproven'
}

/**
 * Refuse a reference that names another record family.
 * @param parsed - parsed reference.
 * @param kind - required family.
 */
function assertKind(parsed: ParsedFusionRef, kind: FusionRefKind): void {
  if (parsed.kind === null || parsed.kind === kind) return
  throw new FusionModeError('INVALID_ARGUMENT', 'expected a ' + kind + ' reference, received a ' + parsed.kind + ' reference')
}
