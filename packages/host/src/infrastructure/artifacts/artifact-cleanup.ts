/**
 * Explicit, preview-bound orphan artifact cleanup primitives for M8-D.
 *
 * These functions implement the infrastructure half of the approved
 * conservative-by-default retention policy: an operator first receives a
 * deterministic dry-run preview, then deletion requires an explicit
 * confirmation token and deletes only the exact files represented by that
 * preview. No model, Lead, Sidekick or automatic timer is authorized by this
 * module; the trusted caller must persist the returned audit fact and must hold
 * the domain writer authority across reference computation and execution.
 *
 * @module @dsh-fusion-preset/host/infrastructure/artifacts/artifact-cleanup
 */

import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { ArtifactIntegrityError, type ArtifactOrphanCandidate, type ArtifactStore } from './artifact-store.ts'

/** Required explicit confirmation for deleting previewed orphan artifact bytes. */
export const ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION = 'DELETE_PREVIEWED_ORPHAN_ARTIFACTS' as const

/** One deterministic dry-run cleanup preview. */
export interface OrphanArtifactCleanupPreview {
  /** Stable preview kind. */
  readonly kind: 'orphan-artifact-cleanup-preview'
  /** Preview format version. */
  readonly previewVersion: 1
  /** UTC preview time. */
  readonly createdAt: string
  /** Minimum orphan age in milliseconds. */
  readonly olderThanMs: number
  /** Sorted reference paths used to compute protection. */
  readonly referencedRelativePaths: readonly string[]
  /** Sorted exact candidates this preview authorizes. */
  readonly candidates: readonly ArtifactOrphanCandidate[]
  /** Total aged orphan candidates visible before the bounded preview selection. */
  readonly totalCandidateCount: number
  /** Whether unlisted aged orphans remain for a later preview after this one completes. */
  readonly truncated: boolean
  /** SHA-256 binding references, age policy, exact candidates and the selection boundary. */
  readonly previewDigest: string
}

/** Per-candidate execution outcome. */
export interface OrphanArtifactCleanupOutcome {
  /** Store-relative candidate path. */
  readonly relativePath: string
  /** Exact execution result. */
  readonly result: 'deleted' | 'missing' | 'changed' | 'protected'
}

/** Auditable execution result. */
export interface OrphanArtifactCleanupResult {
  /** Digest of the executed preview. */
  readonly previewDigest: string
  /** UTC execution completion time. */
  readonly completedAt: string
  /** Per-candidate outcomes in preview order. */
  readonly outcomes: readonly OrphanArtifactCleanupOutcome[]
  /** Counts by outcome. */
  readonly summary: {
    readonly deleted: number
    readonly missing: number
    readonly changed: number
    readonly protected: number
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']'
  if (typeof value === 'object' && value !== null) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function digestPreview(parts: Omit<OrphanArtifactCleanupPreview, 'previewDigest'>): string {
  return createHash('sha256').update(canonicalJson(parts)).digest('hex')
}

/**
 * Build a deterministic dry-run preview of aged unreferenced artifact objects.
 * @param store - content-addressed artifact store.
 * @param referencedRelativePaths - authoritative live references.
 * @param olderThanMs - minimum orphan age; use a conservative positive grace period.
 * @param now - clock injection for tests/audit.
 * @returns exact preview required by execution.
 */
export async function previewOrphanArtifactCleanup(
  store: ArtifactStore,
  referencedRelativePaths: readonly string[],
  olderThanMs: number,
  now: () => Date = () => new Date(),
  maxCandidates: number = Number.POSITIVE_INFINITY,
): Promise<OrphanArtifactCleanupPreview> {
  if (!Number.isFinite(olderThanMs) || olderThanMs < 0) throw new ArtifactIntegrityError('io', 'orphan artifact cleanup requires a non-negative age threshold')
  if (maxCandidates !== Number.POSITIVE_INFINITY && (!Number.isInteger(maxCandidates) || maxCandidates < 1)) {
    throw new ArtifactIntegrityError('io', 'orphan artifact cleanup preview requires a positive integer candidate limit')
  }
  const referenced = [...new Set(referencedRelativePaths)].sort()
  const inspected = [...await store.inspectOrphans(referenced, olderThanMs)]
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  const candidates = inspected.slice(0, maxCandidates)
  const base = {
    kind: 'orphan-artifact-cleanup-preview' as const,
    previewVersion: 1 as const,
    createdAt: now().toISOString(),
    olderThanMs,
    referencedRelativePaths: referenced,
    candidates,
    totalCandidateCount: inspected.length,
    truncated: inspected.length > candidates.length,
  }
  return { ...base, previewDigest: digestPreview(base) }
}

/**
 * Execute exactly one previously authorized preview.
 *
 * Any candidate now named by the authoritative reference set is protected, and
 * every other candidate is deleted only when its exact file identity is still
 * the previewed identity. Changed/missing files are reported, never counted as
 * successful deletion.
 */
export async function executeOrphanArtifactCleanup(options: {
  readonly store: ArtifactStore
  readonly preview: OrphanArtifactCleanupPreview
  readonly referencedRelativePaths: readonly string[]
  readonly confirm: typeof ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION
  readonly now?: () => Date
  /** Synchronous observer of each per-candidate outcome before the next deletion. */
  readonly onOutcome?: (outcome: OrphanArtifactCleanupOutcome) => void
  /**
   * Last authoritative validation immediately before a candidate unlink.
   *
   * The throwing side uses this hook to re-check writer-owned references as
   * close to the filesystem effect as possible. A throw aborts the remaining
   * candidates; already-produced outcomes stay partial facts for the caller's
   * durable terminal audit.
   */
  readonly revalidateCandidate?: (candidate: ArtifactOrphanCandidate) => void | Promise<void>
}): Promise<OrphanArtifactCleanupResult> {
  if (options.confirm !== ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION) {
    throw new ArtifactIntegrityError('io', 'orphan artifact cleanup requires the explicit DELETE_PREVIEWED_ORPHAN_ARTIFACTS confirmation')
  }
  const preview = options.preview
  const base = {
    kind: preview.kind,
    previewVersion: preview.previewVersion,
    createdAt: preview.createdAt,
    olderThanMs: preview.olderThanMs,
    referencedRelativePaths: preview.referencedRelativePaths,
    candidates: preview.candidates,
    totalCandidateCount: preview.totalCandidateCount,
    truncated: preview.truncated,
  }
  if (preview.kind !== 'orphan-artifact-cleanup-preview' || preview.previewVersion !== 1 || digestPreview(base) !== preview.previewDigest) {
    throw new ArtifactIntegrityError('io', 'the orphan artifact cleanup preview is malformed or no longer matches its digest')
  }
  const referenced = new Set(options.referencedRelativePaths)
  const outcomes: OrphanArtifactCleanupOutcome[] = []
  for (const candidate of preview.candidates) {
    if (referenced.has(candidate.relativePath)) {
      const outcome = { relativePath: candidate.relativePath, result: 'protected' as const }
      outcomes.push(outcome)
      options.onOutcome?.(outcome)
      continue
    }
    const validation = options.revalidateCandidate?.(candidate)
    if (validation !== undefined) await validation
    const result = options.store.deleteOrphanCandidateSync(candidate)
    const outcome = { relativePath: candidate.relativePath, result }
    outcomes.push(outcome)
    options.onOutcome?.(outcome)
  }
  const summary = { deleted: 0, missing: 0, changed: 0, protected: 0 }
  for (const outcome of outcomes) summary[outcome.result] += 1
  return {
    previewDigest: preview.previewDigest,
    completedAt: (options.now ?? (() => new Date()))().toISOString(),
    outcomes,
    summary,
  }
}

/**
 * Resolve the per-domain artifact root owned by one Fusion database.
 *
 * The root is a sibling of the database rather than a workspace path. The
 * domain directory name is a keyed-independent hash of the Session id so a
 * native identity can never traverse or overwrite another domain's tree, and
 * content addressing inside one root never becomes a cross-domain grant.
 * @param databasePath - absolute path of the owning Fusion SQLite database.
 * @param leadSessionId - collaboration domain identity.
 * @returns the absolute per-domain artifact root.
 */
export function artifactRootForDomain(databasePath: string, leadSessionId: string): string {
  // The original namespace bytes are part of the durable artifact path contract.
  // Keep them stable across package renames so existing artifacts remain reachable.
  const namespace = Buffer.from('6473682d667573696f6e2d6d6f646520617274696661637420646f6d61696e00', 'hex')
  const domain = createHash('sha256').update(namespace).update(leadSessionId).digest('hex').slice(0, 24)
  return join(dirname(databasePath), 'artifacts', 'domain-' + domain)
}
