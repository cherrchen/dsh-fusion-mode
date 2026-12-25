/**
 * Content-addressed artifact storage.
 *
 * Large payloads live outside the plugin's private SQLite database; the
 * database records only the content hash and the store-relative path. One
 * {@link ArtifactStore} instance owns one private root directory, typically one
 * collaboration domain's `artifacts/` directory.
 *
 * @module @dsh-fusion-preset/host/infrastructure/artifacts
 */

export { ArtifactIntegrityError, ArtifactStore } from './artifact-store.ts'
export type { ArtifactOrphanCandidate, ArtifactStoreOptions, StoredArtifact } from './artifact-store.ts'
export { artifactRootForDomain, ORPHAN_ARTIFACT_CLEANUP_CONFIRMATION, executeOrphanArtifactCleanup, previewOrphanArtifactCleanup } from './artifact-cleanup.ts'
export type { OrphanArtifactCleanupOutcome, OrphanArtifactCleanupPreview, OrphanArtifactCleanupResult } from './artifact-cleanup.ts'
