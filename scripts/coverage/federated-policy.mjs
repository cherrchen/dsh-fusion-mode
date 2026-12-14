/**
 * Archived M8-D policy constants.
 *
 * The historical module surface is preserved for existing consumers, but the
 * values now come from the archived `policies/m8-d.mjs` descriptor instead of
 * being the only policy this engine understands. New milestones select their
 * descriptor through `--policy`; see `scripts/coverage/policy.mjs`.
 *
 * @module scripts/coverage/federated-policy
 */

import m8d from './policies/m8-d.mjs'

/** Digest of the maintainer-accepted baseline the M8-D evidence was measured against. */
export const ACCEPTED_BASELINE_SHA = m8d.baseline.acceptedSha

/** Changed-code bases of the M8-D evidence set. */
export const CHANGED_BASES = Object.freeze({ ...m8d.baseline.changedBases })

/** Platforms the M8-D matrix covers. */
export const PLATFORMS = Object.freeze([...m8d.platforms])

/** Authorized test skips, as `[file, title, platforms, reason]` tuples. */
export const SKIPS = Object.freeze(m8d.skips.map(entry => Object.freeze([...entry])))

/** Native and source obligations of the M8-D policy. */
export const OBLIGATIONS = Object.freeze(m8d.obligations.map(entry => Object.freeze({ ...entry })))

/** Required execution matrix rows of the M8-D policy. */
export const MATRIX = Object.freeze(m8d.matrix.map(entry => Object.freeze({ ...entry })))

export { evaluateObligations } from './policy.mjs'
